# SDK reference

All methods use the project API key configured on the `Inthra` client. Request and response schemas are documented in the Inthra API reference: https://inthra.dev/en/docs/api/authentication

## Constructor

### `new Inthra(options)`

Creates a client.

| Option | Type | Description |
| --- | --- | --- |
| `apiKey` | `string` or function | Project credential from the dashboard. |
| `baseUrl` | `string` | Optional API base URL. Defaults to `https://inthra.dev/api`. |
| `fetch` | `typeof fetch` | Optional custom fetch implementation. |
| `issuer` | `string` | Expected access-token `iss`. Defaults to `inthra.dev`. |
| `agentIssuer` | `string` | Expected agent-token `iss`. Defaults to the origin of `baseUrl`. |
| `jwksUrl` | `string` | Explicit JWKS URL. Defaults to `${baseUrl}/.well-known/jwks.json`. |
| `projectId` | `string` | Project ID used by `client.passwordless`, `client.recovery`, `client.email` and `client.tokens`. |

## `client.auth`

| Method | Description |
| --- | --- |
| `signup(projectId, params, signal?)` | Creates an end user in a project. |
| `loginWithEmail(projectId, params, signal?)` | Logs in with email and password. |
| `loginWithUsername(projectId, params, signal?)` | Logs in with username and password. |
| `requestEmailOTP(projectId, email, signal?)` | Sends a one time sign in code. |
| `loginWithEmailOTP(projectId, email, code, signal?)` | Completes passwordless sign in. |
| `completeMFALogin(projectId, params, signal?)` | Completes an MFA challenge. |
| `verifyEmail(projectId, params, signal?)` | Verifies an email address. |
| `refresh(refreshToken, signal?)` | Rotates a refresh token. |
| `getAuthMethods(projectId, signal?)` | Lists enabled sign in methods. |

## `client.passwordless`

| Method | Description |
| --- | --- |
| `requestCode({ email }, signal?)` | Sends a one-time customer access code. Requires `projectId` on the client. |
| `verifyCode({ email, code }, signal?)` | Verifies the code and returns the standard session or MFA challenge response. |

If the response contains `mfa_required`, call `client.auth.completeMFALogin(projectId, { challenge_token, code })`.

## `client.recovery`

Requires `projectId` on the client. The emailed link points at your frontend;
your page reads `token` and calls `reset`.

| Method | Description |
| --- | --- |
| `requestReset({ email }, signal?)` | Sends a single-use reset link. Response never reveals account existence. |
| `reset({ token, new_password }, signal?)` | Consumes the token, sets the new password and revokes all sessions. No tokens returned. |

## `client.email`

Requires `projectId` on the client and an API key created with the `email.send`
scope. Provider selection and credentials are never part of a send request.
Templates live in the provider (for example Resend), not in Inthra.

| Method | Description |
| --- | --- |
| `send(params, signal?)` | Sends a template or raw content request. |
| `sendTemplate(to, template, signal?)` | Template-mode convenience wrapper. |
| `sendRaw(to, subject, html, text, signal?)` | Raw-content convenience wrapper. |

## `client.emailTemplates`

Requires an API key created with the `email.templates` scope. Manages
per-purpose authentication email overrides (`passwordless`, `email_otp`,
`email_verification`, `password_reset`). Provider-managed templates are
referenced by ID only and managed in the provider (for example Resend).

| Method | Description |
| --- | --- |
| `list(projectId, signal?)` | Lists effective template configuration for every purpose. |
| `save(projectId, purpose, params, signal?)` | Saves one override; mode `default` removes it. Returns the saved template. |
| `saveProviderTemplate(projectId, purpose, templateId, signal?)` | Provider-mode convenience wrapper. |
| `saveCustom(projectId, purpose, content, signal?)` | Custom-content convenience wrapper. |
| `delete(projectId, purpose, signal?)` | Resets one purpose to the built-in default. |

## `client.oauth`

| Method | Description |
| --- | --- |
| `exchange(code, signal?)` | Exchanges the one time OAuth code. |
| `startRequiredMFAEnrollment(params, signal?)` | Starts required TOTP enrollment. |
| `completeRequiredMFAEnrollment(params, signal?)` | Verifies enrollment and gets a session. |
| `authorizationUrl(projectId, provider, redirectUri)` | Builds the browser redirect URL. |

## `client.users`

| Method | Description |
| --- | --- |
| `list(projectId, query?, signal?)` | Lists project users. Supports `limit` and `offset`. |
| `get(projectId, userId, signal?)` | Gets one user. |
| `delete(projectId, userId)` | Deletes a user. |
| `ban(projectId, userId, reason?)` | Bans a user. |
| `unban(projectId, userId)` | Restores a banned user. |

## `client.sessions`

| Method | Description |
| --- | --- |
| `listProject(projectId, signal?)` | Lists active project sessions. |
| `listUser(projectId, userId, signal?)` | Lists sessions for one user. |
| `revoke(projectId, sessionId)` | Revokes one session. |
| `revokeAllForUser(projectId, userId)` | Revokes all sessions for one user. |

## `client.tokens`

Verifies end-user access tokens locally with the published JWKS document.
Requires a `projectId` on the client or an explicit project argument.

| Method | Description |
| --- | --- |
| `verify(accessToken, projectId?)` | Verifies the token and returns its claims. Rejects anything that is not a current RS256 access token for that project. |
| `verifyAgent(accessToken, resourceURI)` | Verifies an OAuth agent access token for a protected resource. Rejects anything that is not a current agent token bound to that resource. |

Checks: `alg` is `RS256`, `typ` is `at+jwt`, `kid` matches a published key,
`iss` equals the configured issuer, `aud` equals the project id,
`token_use` is `access`, `exp` is in the future and `iat` is not, with 60
seconds of clock skew. An unknown `kid` triggers one rate-limited refetch, so
key rotation needs no configuration. Tokens are capped at 8 KiB.

`verifyAgent` runs the same signature and key-caching checks against the
authorization server's key set, then requires `token_use=agent_access`,
exactly one audience equal to `resourceURI`, and non-empty `client_id`,
`scope`, `grant_id` and `project_id` claims. The two verifiers are mutually
exclusive by `token_use`.

## Errors

Failed requests throw `ApiError` with an HTTP `status` and the API error message.
Failed verification throws `TokenVerificationError`.

## Scope

The SDK does not include dashboard operations, account sessions, organization management, API key management, webhook configuration, audit logs, or end user `/me` endpoints that require a user session token.
