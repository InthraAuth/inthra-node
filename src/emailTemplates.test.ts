import { describe, expect, test } from "bun:test";
import { Inthra } from "./client";
import { ApiError } from "./errors";

function clientWith(fetchMock: typeof fetch) {
  return new Inthra({ apiKey: "inthra_test", baseUrl: "https://api.test", fetch: fetchMock });
}

describe("authentication email templates", () => {
  test("lists templates for a project", async () => {
    const client = clientWith((async (url: string, init: RequestInit) => {
      expect(url).toBe("https://api.test/v1/projects/project-1/mail/templates");
      expect((init.headers as Headers).get("Authorization")).toBe("Bearer inthra_test");
      return new Response(
        JSON.stringify({
          templates: [
            {
              purpose: "passwordless",
              mode: "default",
              has_override: false,
              provider_supported: true,
              variables: [{ name: "code", description: "The one-time sign-in code." }],
            },
          ],
        }),
        { status: 200 },
      );
    }) as typeof fetch);

    const res = await client.emailTemplates.list("project-1");
    expect(res.templates[0]?.purpose).toBe("passwordless");
    expect(res.templates[0]?.variables[0]?.name).toBe("code");
  });

  test("saves a provider template by ID only", async () => {
    let sent: any;
    const client = clientWith((async (url: string, init: RequestInit) => {
      expect(url).toBe("https://api.test/v1/projects/project-1/mail/templates/passwordless");
      expect(init.method).toBe("PUT");
      sent = JSON.parse(init.body as string);
      return new Response(
        JSON.stringify({
          template: {
            purpose: "passwordless",
            mode: "provider",
            provider_template_id: "tpl_access",
            has_override: true,
            provider_supported: true,
            variables: [],
          },
        }),
        { status: 200 },
      );
    }) as typeof fetch);

    const saved = await client.emailTemplates.saveProviderTemplate("project-1", "passwordless", "tpl_access");
    expect(sent).toEqual({ mode: "provider", provider_template_id: "tpl_access" });
    expect(saved.provider_template_id).toBe("tpl_access");
  });

  test("saves custom content and deletes an override", async () => {
    const calls: Array<{ method: string; url: string; body: any }> = [];
    const client = clientWith((async (url: string, init: RequestInit) => {
      calls.push({ method: init.method ?? "", url, body: init.body ? JSON.parse(init.body as string) : undefined });
      if ((init.method ?? "").toUpperCase() === "DELETE") return new Response(null, { status: 204 });
      return new Response(
        JSON.stringify({
          template: {
            purpose: "email_otp",
            mode: "custom",
            subject: "Code {{code}}",
            has_override: true,
            provider_supported: false,
            variables: [],
          },
        }),
        { status: 200 },
      );
    }) as typeof fetch);

    await client.emailTemplates.saveCustom("project-1", "email_otp", {
      subject: "Code {{code}}",
      html: "<p>{{code}}</p>",
    });
    await client.emailTemplates.delete("project-1", "email_otp");

    expect(calls[0]?.method).toBe("PUT");
    expect(calls[0]?.body).toEqual({ mode: "custom", subject: "Code {{code}}", html_body: "<p>{{code}}</p>" });
    expect(calls[1]?.method).toBe("DELETE");
    expect(calls[1]?.url).toBe("https://api.test/v1/projects/project-1/mail/templates/email_otp");
  });

  test("surfaces scope errors as ApiError", async () => {
    const client = clientWith((async () =>
      new Response(JSON.stringify({ error: "forbidden" }), { status: 403 })) as typeof fetch);
    try {
      await client.emailTemplates.list("project-1");
      throw new Error("expected failure");
    } catch (error) {
      expect(error instanceof ApiError).toBe(true);
      expect((error as ApiError).status).toBe(403);
    }
  });
});
