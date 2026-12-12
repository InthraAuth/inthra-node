import {
  createPublicKey,
  verify as verifySignature,
  type KeyObject,
} from "node:crypto";
import { TokenVerificationError } from "./errors";

const MAX_TOKEN_LENGTH = 8192;
const CLOCK_SKEW_SECONDS = 60;
const DEFAULT_CACHE_SECONDS = 300;
const MIN_CACHE_SECONDS = 30;
const MAX_CACHE_SECONDS = 3600;
const FORCED_REFRESH_MIN_MS = 10_000;

type Jwk = {
  kty?: unknown;
  use?: unknown;
  alg?: unknown;
  kid?: unknown;
  n?: unknown;
  e?: unknown;
};

type JwksDocument = { keys?: Jwk[] };

/** Claims returned by {@link TokenVerifier.verify}. */
export type AccessTokenClaims = {
  /** Issuer, `inthra.dev` by default. */
  iss: string;
  /** Project user id. */
  sub: string;
  /** Project id; always bound to exactly one project. */
  aud: string | string[];
  /** Issued-at, in seconds since the epoch. */
  iat: number;
  /** Expiry, in seconds since the epoch. */
  exp: number;
  /** Unique token id. */
  jti?: string;
  /** Always `access` for a verifiable end-user access token. */
  token_use: "access";
  /** Project user id, same value as `sub`. */
  user_id?: string;
  /** Project id, same value as `aud`. */
  project_id?: string;
  /** Server-side session id. */
  session_id?: string;
  [claim: string]: unknown;
};

/** Options for {@link TokenVerifier}. */
export type TokenVerifierOptions = {
  /** API base URL used to derive the JWKS URL. */
  baseUrl: string;
  /** Fetch implementation, normally the client's. */
  fetch: typeof fetch;
  /** Expected `iss` claim. */
  issuer: string;
  /** Explicit JWKS URL, overriding `${baseUrl}/.well-known/jwks.json`. */
  jwksUrl?: string;
  /** Default project id used as the expected `aud` claim. */
  projectId?: string;
};

/**
 * Verifies Inthra end-user access tokens locally with the public JWKS
 * document. Keys are cached for the document's `max-age` and refetched when an
 * unknown `kid` appears, so rotation needs no client configuration.
 */
export class TokenVerifier {
  private readonly url: string;
  private readonly issuer: string;
  private readonly projectId?: string;
  private readonly fetchImpl: typeof fetch;
  private readonly keys = new Map<string, KeyObject>();
  private expiresAt = 0;
  private etag?: string;
  private lastForcedRefresh = 0;
  private loading?: Promise<void>;

  constructor(options: TokenVerifierOptions) {
    this.url = options.jwksUrl ?? `${options.baseUrl}/.well-known/jwks.json`;
    this.issuer = options.issuer;
    this.projectId = options.projectId;
    this.fetchImpl = options.fetch;
  }

  /**
   * Verifies an access token and returns its claims.
   *
   * @param accessToken - Token issued by login, refresh, or an MFA flow.
   * @param projectId - Expected project id; defaults to the client's `projectId`.
   */
  async verify(
    accessToken: string,
    projectId?: string,
  ): Promise<AccessTokenClaims> {
    const audience = projectId ?? this.projectId;
    if (!audience) {
      throw new TokenVerificationError(
        "projectId is required to verify an access token",
      );
    }
    if (typeof accessToken !== "string" || accessToken.length === 0) {
      throw new TokenVerificationError("access token is empty");
    }
    if (accessToken.length > MAX_TOKEN_LENGTH) {
      throw new TokenVerificationError("access token is too large");
    }

    const parts = accessToken.split(".");
    if (parts.length !== 3) {
      throw new TokenVerificationError("access token is malformed");
    }

    const header = parseJson(parts[0], "header");
    if (!isObject(header)) {
      throw new TokenVerificationError("access token header is malformed");
    }
    if (header.alg !== "RS256") {
      throw new TokenVerificationError("unsupported access token algorithm");
    }
    if (header.typ !== "at+jwt") {
      throw new TokenVerificationError("unexpected access token type");
    }
    if (header.crit !== undefined) {
      throw new TokenVerificationError("unsupported critical header");
    }
    const kid = header.kid;
    if (typeof kid !== "string" || kid.length === 0) {
      throw new TokenVerificationError("access token has no key id");
    }

    const key = await this.publicKey(kid);
    const signed = Buffer.from(`${parts[0]}.${parts[1]}`);
    if (!verifySignature("RSA-SHA256", signed, key, decodeSegment(parts[2]))) {
      throw new TokenVerificationError("access token signature is invalid");
    }

    const claims = parseJson(parts[1], "payload");
    if (!isObject(claims)) {
      throw new TokenVerificationError("access token payload is malformed");
    }
    this.validateClaims(claims, audience);
    return claims as AccessTokenClaims;
  }

  private async publicKey(kid: string): Promise<KeyObject> {
    let key = this.keys.get(kid);
    if (key && Date.now() < this.expiresAt) return key;

    await this.refresh(false);
    key = this.keys.get(kid);
    if (key) return key;

    // The key may have rotated since the cached document was fetched.
    await this.refresh(true);
    key = this.keys.get(kid);
    if (!key) {
      throw new TokenVerificationError(`unknown access token key id "${kid}"`);
    }
    return key;
  }

  private async refresh(force: boolean): Promise<void> {
    const now = Date.now();
    if (!force && this.keys.size > 0 && now < this.expiresAt) return;
    if (force && now - this.lastForcedRefresh < FORCED_REFRESH_MIN_MS) return;
    if (this.loading) return this.loading;

    if (force) this.lastForcedRefresh = now;
    const run = this.fetchKeys().finally(() => {
      this.loading = undefined;
    });
    this.loading = run;
    return run;
  }

  private async fetchKeys(): Promise<void> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.etag) headers["If-None-Match"] = this.etag;

    const response = await this.fetchImpl(this.url, { headers });
    const ttl = cacheSeconds(response.headers.get("Cache-Control"));

    if (response.status === 304) {
      if (!this.etag) {
        throw new TokenVerificationError(
          "JWKS returned not-modified without a cached document",
        );
      }
      this.expiresAt = Date.now() + ttl * 1000;
      return;
    }
    if (!response.ok) {
      throw new TokenVerificationError(
        `JWKS request failed (${response.status})`,
      );
    }

    const document = (await response.json()) as JwksDocument;
    if (!document || !Array.isArray(document.keys)) {
      throw new TokenVerificationError("JWKS document is malformed");
    }

    const keys = new Map<string, KeyObject>();
    for (const jwk of document.keys) {
      if (!isObject(jwk) || jwk.kty !== "RSA") {
        throw new TokenVerificationError("JWKS contains an invalid key");
      }
      if (
        typeof jwk.kid !== "string" ||
        jwk.kid.length === 0 ||
        typeof jwk.n !== "string" ||
        typeof jwk.e !== "string"
      ) {
        throw new TokenVerificationError("JWKS contains an invalid key");
      }
      if (
        (typeof jwk.use === "string" && jwk.use !== "sig") ||
        (typeof jwk.alg === "string" && jwk.alg !== "RS256")
      ) {
        continue;
      }
      if (keys.has(jwk.kid)) {
        throw new TokenVerificationError(
          `JWKS contains duplicate key id "${jwk.kid}"`,
        );
      }
      try {
        keys.set(
          jwk.kid,
          createPublicKey({
            key: { kty: "RSA", n: jwk.n, e: jwk.e },
            format: "jwk",
          }),
        );
      } catch {
        throw new TokenVerificationError(
          `JWKS key "${jwk.kid}" is invalid`,
        );
      }
    }
    if (keys.size === 0) {
      throw new TokenVerificationError("JWKS contains no usable keys");
    }

    this.keys.clear();
    for (const [kid, key] of keys) this.keys.set(kid, key);
    this.expiresAt = Date.now() + ttl * 1000;
    this.etag = response.headers.get("ETag") ?? undefined;
  }

  private validateClaims(
    claims: Record<string, unknown>,
    audience: string,
  ): void {
    if (claims.iss !== this.issuer) {
      throw new TokenVerificationError("unexpected access token issuer");
    }
    if (!audienceMatches(claims.aud, audience)) {
      throw new TokenVerificationError(
        "access token audience does not match the project",
      );
    }
    if (claims.token_use !== "access") {
      throw new TokenVerificationError("not an access token");
    }
    if (typeof claims.sub !== "string" || claims.sub.length === 0) {
      throw new TokenVerificationError("access token has no subject");
    }

    const now = Math.floor(Date.now() / 1000);
    if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp)) {
      throw new TokenVerificationError("access token has no expiry");
    }
    if (now > claims.exp + CLOCK_SKEW_SECONDS) {
      throw new TokenVerificationError("access token has expired");
    }
    if (typeof claims.iat !== "number" || !Number.isFinite(claims.iat)) {
      throw new TokenVerificationError("access token has no issue time");
    }
    if (claims.iat > now + CLOCK_SKEW_SECONDS) {
      throw new TokenVerificationError(
        "access token issue time is in the future",
      );
    }
    if (claims.nbf !== undefined) {
      if (typeof claims.nbf !== "number" || !Number.isFinite(claims.nbf)) {
        throw new TokenVerificationError("access token has an invalid not-before");
      }
      if (claims.nbf > now + CLOCK_SKEW_SECONDS) {
        throw new TokenVerificationError("access token is not valid yet");
      }
    }
    if (claims.user_id !== undefined && claims.user_id !== claims.sub) {
      throw new TokenVerificationError(
        "access token user_id does not match the subject",
      );
    }
    if (claims.project_id !== undefined && claims.project_id !== audience) {
      throw new TokenVerificationError(
        "access token project_id does not match the audience",
      );
    }
  }
}

function parseJson(segment: string, part: string): unknown {
  try {
    return JSON.parse(decodeSegment(segment).toString("utf8")) as unknown;
  } catch (error) {
    if (error instanceof TokenVerificationError) throw error;
    throw new TokenVerificationError(`access token ${part} is malformed`);
  }
}

function decodeSegment(segment: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) {
    throw new TokenVerificationError("access token is malformed");
  }
  return Buffer.from(segment, "base64url");
}

function audienceMatches(aud: unknown, expected: string): boolean {
  if (typeof aud === "string") return aud === expected;
  return Array.isArray(aud) && aud.some((value) => value === expected);
}

function cacheSeconds(header: string | null): number {
  if (!header) return DEFAULT_CACHE_SECONDS;
  if (/\bno-store\b|\bno-cache\b/i.test(header)) return 0;
  const match = header.match(/max-age=(\d+)/i);
  if (!match) return DEFAULT_CACHE_SECONDS;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds)) return DEFAULT_CACHE_SECONDS;
  return Math.min(MAX_CACHE_SECONDS, Math.max(MIN_CACHE_SECONDS, seconds));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
