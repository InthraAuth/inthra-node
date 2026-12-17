import type {
  AccessTokenClaims,
  AgentAccessTokenClaims,
  TokenVerifier,
} from "../tokens";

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

  /**
   * Verifies an OAuth agent access token for a protected resource.
   *
   * @param accessToken - Token issued by the Agent Authorization token endpoint.
   * @param resourceURI - Canonical URI of the registered protected resource.
   */
  verifyAgent(
    accessToken: string,
    resourceURI: string,
  ): Promise<AgentAccessTokenClaims> {
    return this.verifier.verifyAgent(accessToken, resourceURI);
  }
}
