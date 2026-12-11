# @inthraauth/sdk

Node SDK for the Inthra public project API.

This package only includes endpoints that accept a project API key. Dashboard and account endpoints use browser sessions and are not part of the SDK.

Documentation: https://inthra.dev/en/docs/api/authentication

## Install

```bash
npm install @inthraauth/sdk
```

## Usage

```ts
import { Inthra } from "@inthraauth/sdk";

const inthra = new Inthra({
  apiKey: process.env.INTHRA_PROJECT_CREDENTIAL!,
  projectId: process.env.INTHRA_PROJECT_ID!,
});

const session = await inthra.auth.loginWithEmail("project_123", {
  email: "user@example.com",
  password: "correct-horse-battery-staple",
});
```

JavaScript works the same way:

```js
const { Inthra } = require("@inthraauth/sdk");
const inthra = new Inthra({ apiKey: process.env.INTHRA_PROJECT_CREDENTIAL });
const users = await inthra.users.list("project_123", { limit: 20 });

// Passwordless customer access
await inthra.passwordless.requestCode({ email: "customer@example.com" });
const session = await inthra.passwordless.verifyCode({ email: "customer@example.com", code: "123456" });
```

### Password recovery

Your reset page owns the UI; Inthra delivers the link and consumes the token.

```ts
await inthra.recovery.requestReset({ email: "customer@example.com" });

// On your /reset-password page, read token from the link:
await inthra.recovery.reset({
  token,
  new_password: newPassword,
});
```

### Transactional email

Create the API key with the `email.send` scope in the dashboard. Templates are
managed in your provider (for example Resend), not in Inthra.

```ts
// Provider-managed template:
await inthra.email.sendTemplate(
  ["customer@example.com"],
  { id: "tpl_welcome", variables: { name: "Ada" } },
);

// Raw content:
await inthra.email.sendRaw(
  ["customer@example.com"], "Hello", "<b>Hello</b>", "Hello",
);
```

### Authentication email templates

Create the API key with the `email.templates` scope in the dashboard to
manage per-purpose authentication email overrides programmatically. Without
an override, Inthra sends its built-in email.

```ts
// Provider-managed template (Resend template ID, managed in Resend):
await inthra.emailTemplates.saveProviderTemplate(projectId, "passwordless", "tpl_access_code");

// Custom content with {{variable}} placeholders:
await inthra.emailTemplates.saveCustom(projectId, "passwordless", {
  subject: "Your code is {{code}}",
  html: "<p>Your code is <strong>{{code}}</strong> and expires in {{expires_in_minutes}} minutes.</p>",
});

// Back to the built-in email:
await inthra.emailTemplates.delete(projectId, "passwordless");
```

Keep project credentials on a trusted server. Never ship them in browser code.

## API groups

See [docs/api.md](docs/api.md) for the full function list.

- `auth`: signup, login, OTP, MFA challenge, verification, refresh, auth methods
- `passwordless`: customer access code request and verification
- `recovery`: password reset link request and token consumption
- `email`: template or raw transactional email (requires `email.send` scope)
- `emailTemplates`: manage per-purpose authentication email templates (requires `email.templates` scope)
- `oauth`: code exchange, required MFA continuation, authorization URL
- `users`: list, get, ban, unban, delete
- `sessions`: list project sessions, list user sessions, revoke sessions

## Development

```bash
bun run typecheck
bun run build
bun run test
```
