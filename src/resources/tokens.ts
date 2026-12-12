import type { AccessTokenClaims, TokenVerifier } from "../tokens";

/** Local verification of end-user access tokens. */
export class TokensResource {
  constructor(private readonly verifier: TokenVerifier) {}

  /**
   * Verifies an access token against the published JWKS document.
   *
   * @param accessToken - Token issued by login, refresh, or an MFA flow.
   * @param projectId - Expected project id; defaults to the client's `projectId`.
   */
  verify(accessToken: string, projectId?: string): Promise<AccessTokenClaims> {
    return this.verifier.verify(accessToken, projectId);
  }
}
