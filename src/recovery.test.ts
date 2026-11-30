import { describe, expect, test } from "bun:test";
import { Inthra } from "./client";
import { ApiError } from "./errors";

type Call = { url: string; init: RequestInit };

function mockClient(calls: Array<Call>, status = 200, body: unknown = { message: "ok" }, projectId = "project-1") {
  const fetchMock = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return new Inthra({ apiKey: "inthra_test", baseUrl: "https://api.test", fetch: fetchMock, projectId });
}

describe("password recovery", () => {
  test("requests a reset link with the project credential", async () => {
    const calls: Array<Call> = [];
    const client = mockClient(calls, 202, { message: "if the account exists, a password reset link was sent" });

    const result = await client.recovery.requestReset({ email: "user@example.com" });

    expect(result.message).toBe("if the account exists, a password reset link was sent");
    expect(calls[0].url).toBe("https://api.test/v1/projects/project-1/password/forgot");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(calls[0].init.body as string).email).toBe("user@example.com");
  });

  test("completes recovery without returning tokens", async () => {
    const calls: Array<Call> = [];
    const client = mockClient(calls, 200, { message: "password updated" });

    const result = await client.recovery.reset({
      token: "token_123",
      new_password: "NewStrongPass1!",
    });

    expect(result.message).toBe("password updated");
    expect(calls[0].url).toBe("https://api.test/v1/projects/project-1/password/reset");
    expect(JSON.parse(calls[0].init.body as string).token).toBe("token_123");
    expect("access_token" in result).toBe(false);
  });

  test("uses the configured project and fails clearly without one", async () => {
    const calls: Array<Call> = [];
    const client = new Inthra({
      apiKey: "inthra_test",
      projectId: "default-project",
      baseUrl: "https://api.test",
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ message: "ok" }), { status: 200 });
      }) as typeof fetch,
    });

    await client.recovery.requestReset({ email: "user@example.com" });
    expect(calls[0].url).toBe("https://api.test/v1/projects/default-project/password/forgot");

    const noProject = new Inthra({ apiKey: "inthra_test", baseUrl: "https://api.test" });
    let threw = false;
    try {
      await noProject.recovery.reset({ token: "x", new_password: "y" });
    } catch (error) {
      threw = error instanceof Error;
    }
    expect(threw).toBe(true);
  });

  test("maps invalid token errors to ApiError", async () => {
    const client = mockClient([], 400, { error: "invalid or expired reset token" });
    try {
      await client.recovery.reset({ token: "bad", new_password: "NewStrongPass1!" });
      throw new Error("expected failure");
    } catch (error) {
      expect(error instanceof ApiError).toBe(true);
      expect((error as ApiError).status).toBe(400);
      expect((error as ApiError).message).toBe("invalid or expired reset token");
    }
  });
});
