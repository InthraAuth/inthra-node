import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { describe, expect, test } from "bun:test";
import { Inthra } from "./client";
import { TokenVerificationError } from "./errors";

const primary = generateKeyPairSync("rsa", { modulusLength: 2048 });
const secondary = generateKeyPairSync("rsa", { modulusLength: 2048 });

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function jwkFor(
  key: KeyObject,
  kid: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return { ...key.export({ format: "jwk" }), use: "sig", alg: "RS256", kid, ...overrides };
}

function claims(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: "inthra.dev",
    sub: "user-1",
    aud: "project-1",
    iat: now,
    exp: now + 600,
    jti: "token-1",
    token_use: "access",
    user_id: "user-1",
    project_id: "project-1",
    session_id: "session-1",
    ...overrides,
  };
}

function signToken(
  key: KeyObject,
  payload: Record<string, unknown>,
  options: {
    kid?: string;
    alg?: string;
    typ?: string;
    signature?: string;
  } = {},
): string {
  const header = {
    alg: options.alg ?? "RS256",
    typ: options.typ ?? "at+jwt",
    kid: options.kid ?? "key-1",
  };
  const input = `${encode(header)}.${encode(payload)}`;
  const signature =
    options.signature ??
    sign("RSA-SHA256", Buffer.from(input), key).toString("base64url");
  return `${input}.${signature}`;
}

function jwksServer(keys: Array<Record<string, unknown>>) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(url),
      headers: (init?.headers ?? {}) as Record<string, string>,
    });
    return new Response(JSON.stringify({ keys }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=300",
        ETag: '"v1"',
      },
    });
  }) as typeof fetch;
  return { impl, calls };
}

function newClient(fetchImpl: typeof fetch, projectId: string | undefined = "project-1") {
  return new Inthra({
    apiKey: "inthra_test",
    projectId,
    baseUrl: "https://api.test",
    fetch: fetchImpl,
  });
}

async function expectTokenError(promise: Promise<unknown>, fragment: string) {
  let error: unknown;
  try {
    await promise;
  } catch (caught) {
    error = caught;
  }
  expect(error instanceof TokenVerificationError).toBe(true);
  expect((error as Error).message).toContain(fragment);
}

describe("access token verification", () => {
  test("verifies a valid access token", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);
    const result = await inthra.tokens.verify(signToken(primary.privateKey, claims()));

    expect(result.sub).toBe("user-1");
    expect(result.aud).toBe("project-1");
    expect(result.token_use).toBe("access");
    expect(jwks.calls[0].url).toBe("https://api.test/.well-known/jwks.json");
  });

  test("uses an explicit JWKS URL when configured", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = new Inthra({
      apiKey: "inthra_test",
      projectId: "project-1",
      baseUrl: "https://api.test",
      jwksUrl: "https://keys.test/jwks.json",
      fetch: jwks.impl,
    });

    await inthra.tokens.verify(signToken(primary.privateKey, claims()));
    expect(jwks.calls[0].url).toBe("https://keys.test/jwks.json");
  });

  test("rejects a token for another project", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);
    const token = signToken(primary.privateKey, claims());

    await expectTokenError(inthra.tokens.verify(token, "project-2"), "audience");
  });

  test("rejects an expired token", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);
    const now = Math.floor(Date.now() / 1000);

    await expectTokenError(
      inthra.tokens.verify(
        signToken(primary.privateKey, claims({ iat: now - 180, exp: now - 120 })),
      ),
      "expired",
    );
  });

  test("rejects an issue time in the future", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);
    const now = Math.floor(Date.now() / 1000);

    await expectTokenError(
      inthra.tokens.verify(signToken(primary.privateKey, claims({ iat: now + 120 }))),
      "future",
    );
  });

  test("rejects an HS256 token", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);
    const token = signToken(primary.privateKey, claims(), { alg: "HS256" });

    await expectTokenError(inthra.tokens.verify(token), "algorithm");
  });

  test("rejects an unsigned token", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);
    const token = signToken(primary.privateKey, claims(), { alg: "none", signature: "" });

    await expectTokenError(inthra.tokens.verify(token), "algorithm");
  });

  test("rejects an unknown key id after one forced refresh", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);
    const token = signToken(primary.privateKey, claims(), { kid: "key-2" });

    await expectTokenError(inthra.tokens.verify(token), "unknown access token key id");
    expect(jwks.calls.length).toBe(2);
  });

  test("rejects an unexpected token type", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);
    const token = signToken(primary.privateKey, claims(), { typ: "JWT" });

    await expectTokenError(inthra.tokens.verify(token), "type");
  });

  test("rejects a refresh token", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);
    const token = signToken(primary.privateKey, claims({ token_use: "refresh" }));

    await expectTokenError(inthra.tokens.verify(token), "not an access token");
  });

  test("rejects a wrong issuer", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);
    const token = signToken(primary.privateKey, claims({ iss: "other" }));

    await expectTokenError(inthra.tokens.verify(token), "issuer");
  });

  test("rejects mismatched user and project claims", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);

    await expectTokenError(
      inthra.tokens.verify(signToken(primary.privateKey, claims({ user_id: "user-2" }))),
      "user_id",
    );
    await expectTokenError(
      inthra.tokens.verify(signToken(primary.privateKey, claims({ project_id: "project-2" }))),
      "project_id",
    );
  });

  test("rejects a tampered signature", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);
    const parts = signToken(primary.privateKey, claims()).split(".");
    parts[2] = "A".repeat(parts[2].length);

    await expectTokenError(inthra.tokens.verify(parts.join(".")), "signature");
  });

  test("caches the key set across verifications", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);
    const token = signToken(primary.privateKey, claims());

    await inthra.tokens.verify(token);
    await inthra.tokens.verify(token);
    expect(jwks.calls.length).toBe(1);
  });

  test("refetches the key set after a rotation", async () => {
    const keys = [jwkFor(primary.publicKey, "key-1")];
    const jwks = jwksServer(keys);
    const inthra = newClient(jwks.impl);

    await inthra.tokens.verify(signToken(primary.privateKey, claims()));

    keys.push(jwkFor(secondary.publicKey, "key-2"));
    await inthra.tokens.verify(
      signToken(secondary.privateKey, claims(), { kid: "key-2" }),
    );

    expect(jwks.calls.length).toBe(2);
  });

  test("rejects a duplicate key id", async () => {
    const entry = jwkFor(primary.publicKey, "key-1");
    const jwks = jwksServer([entry, entry]);
    const inthra = newClient(jwks.impl);

    await expectTokenError(
      inthra.tokens.verify(signToken(primary.privateKey, claims())),
      "duplicate key id",
    );
  });

  test("rejects an oversized token", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);

    await expectTokenError(inthra.tokens.verify("a".repeat(8193)), "too large");
  });

  test("rejects a malformed token", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);

    await expectTokenError(inthra.tokens.verify("a.b"), "malformed");
  });

  test("requires a project id", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = new Inthra({
      apiKey: "inthra_test",
      baseUrl: "https://api.test",
      fetch: jwks.impl,
    });

    await expectTokenError(
      inthra.tokens.verify(signToken(primary.privateKey, claims())),
      "projectId",
    );
  });
});

const agentResource = "https://booking.example.com/mcp";

function agentClaims(
  issuer: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: issuer,
    sub: "account-1",
    aud: agentResource,
    iat: now,
    exp: now + 300,
    jti: "agent-token-1",
    token_use: "agent_access",
    client_id: "https://client.example.com/meta.json",
    scope: "legal:read legal:write",
    grant_id: "6f9c2f0e-1a2b-4c3d-8e4f-5a6b7c8d9e0f",
    project_id: "0b1c2d3e-4f50-4617-8899-aabbccddeeff",
    ...overrides,
  };
}

describe("agent access token verification", () => {
  test("verifies a valid agent token", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);
    const result = await inthra.tokens.verifyAgent(
      signToken(primary.privateKey, agentClaims("https://api.test")),
      agentResource,
    );

    expect(result.sub).toBe("account-1");
    expect(result.aud).toBe(agentResource);
    expect(result.token_use).toBe("agent_access");
    expect(result.client_id).toBe("https://client.example.com/meta.json");
    expect(result.grant_id).toBe("6f9c2f0e-1a2b-4c3d-8e4f-5a6b7c8d9e0f");
    expect(result.scope).toBe("legal:read legal:write");
  });

  test("uses an explicit agent issuer when configured", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = new Inthra({
      apiKey: "inthra_test",
      projectId: "project-1",
      baseUrl: "https://api.test",
      agentIssuer: "https://auth.test",
      fetch: jwks.impl,
    });

    await inthra.tokens.verifyAgent(
      signToken(primary.privateKey, agentClaims("https://auth.test")),
      agentResource,
    );
  });

  test("rejects a token for another resource", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);

    await expectTokenError(
      inthra.tokens.verifyAgent(
        signToken(primary.privateKey, agentClaims("https://api.test")),
        "https://other.example.com/mcp",
      ),
      "audience",
    );
  });

  test("rejects a wrong issuer", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);

    await expectTokenError(
      inthra.tokens.verifyAgent(
        signToken(primary.privateKey, agentClaims("https://evil.test")),
        agentResource,
      ),
      "issuer",
    );
  });

  test("rejects a refresh token use", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);

    await expectTokenError(
      inthra.tokens.verifyAgent(
        signToken(primary.privateKey, agentClaims("https://api.test", { token_use: "refresh" })),
        agentResource,
      ),
      "not an agent access token",
    );
  });

  test("rejects an ordinary user access token", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);

    await expectTokenError(
      inthra.tokens.verifyAgent(signToken(primary.privateKey, claims()), agentResource),
      "issuer",
    );
  });

  test("rejects an agent token as a user token", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);

    await expectTokenError(
      inthra.tokens.verify(signToken(primary.privateKey, agentClaims("https://api.test"))),
      "issuer",
    );
  });

  test("rejects a wrong typ", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);

    await expectTokenError(
      inthra.tokens.verifyAgent(
        signToken(primary.privateKey, agentClaims("https://api.test"), { typ: "JWT" }),
        agentResource,
      ),
      "type",
    );
  });

  test("rejects missing binding claims", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);

    for (const name of ["client_id", "grant_id", "project_id"]) {
      await expectTokenError(
        inthra.tokens.verifyAgent(
          signToken(primary.privateKey, agentClaims("https://api.test", { [name]: "" })),
          agentResource,
        ),
        "binding",
      );
    }
    await expectTokenError(
      inthra.tokens.verifyAgent(
        signToken(primary.privateKey, agentClaims("https://api.test", { scope: "" })),
        agentResource,
      ),
      "scope",
    );
  });

  test("rejects an expired agent token and a future issue time", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);
    const now = Math.floor(Date.now() / 1000);

    await expectTokenError(
      inthra.tokens.verifyAgent(
        signToken(primary.privateKey, agentClaims("https://api.test", { iat: now - 600, exp: now - 300 })),
        agentResource,
      ),
      "expired",
    );
    await expectTokenError(
      inthra.tokens.verifyAgent(
        signToken(primary.privateKey, agentClaims("https://api.test", { iat: now + 120 })),
        agentResource,
      ),
      "future",
    );
  });

  test("rejects HS256 and unsigned agent tokens", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);

    await expectTokenError(
      inthra.tokens.verifyAgent(
        signToken(primary.privateKey, agentClaims("https://api.test"), { alg: "HS256" }),
        agentResource,
      ),
      "algorithm",
    );
    await expectTokenError(
      inthra.tokens.verifyAgent(
        signToken(primary.privateKey, agentClaims("https://api.test"), { alg: "none", signature: "" }),
        agentResource,
      ),
      "algorithm",
    );
  });

  test("requires a resource URI and rejects oversized tokens", async () => {
    const jwks = jwksServer([jwkFor(primary.publicKey, "key-1")]);
    const inthra = newClient(jwks.impl);

    await expectTokenError(
      inthra.tokens.verifyAgent(
        signToken(primary.privateKey, agentClaims("https://api.test")),
        "",
      ),
      "resourceURI",
    );
    await expectTokenError(inthra.tokens.verifyAgent("a".repeat(8193), agentResource), "too large");
  });
});
