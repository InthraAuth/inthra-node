import { describe, expect, test } from "bun:test";
import { Inthra } from "./client";
import { ApiError } from "./errors";

type Call = { url: string; init: RequestInit };

function clientWith(fetchMock: typeof fetch, projectId = "project-1") {
  return new Inthra({ apiKey: "inthra_test", baseUrl: "https://api.test", fetch: fetchMock, projectId });
}

describe("transactional email", () => {
  test("sends a provider-managed template reference", async () => {
    let sent: any;
    const client = clientWith((async (url: string, init: RequestInit) => {
      expect(url).toBe("https://api.test/v1/projects/project-1/email/send");
      expect((init.headers as Headers).get("Authorization")).toBe("Bearer inthra_test");
      sent = JSON.parse(init.body as string);
      return new Response(JSON.stringify({ message_id: "msg_123" }), { status: 200 });
    }) as typeof fetch);

    const result = await client.email.sendTemplate(
      ["outside@example.com"],
      { id: "tpl_welcome", variables: { name: "Ada" } },
    );

    expect(sent.template.id).toBe("tpl_welcome");
    expect(sent.template.variables.name).toBe("Ada");
    expect(sent.to[0]).toBe("outside@example.com");
    expect(sent.subject).toBe(undefined);
    expect(result.message_id).toBe("msg_123");
  });

  test("sends raw html and text without a template", async () => {
    let sent: any;
    const client = clientWith((async (_url: string, init: RequestInit) => {
      sent = JSON.parse(init.body as string);
      return new Response(JSON.stringify({ message_id: "msg_456" }), { status: 200 });
    }) as typeof fetch);

    const result = await client.email.sendRaw(
      ["outside@example.com"], "Hello", "<b>Hello</b>", "Hello",
    );

    expect(sent.subject).toBe("Hello");
    expect(sent.html).toBe("<b>Hello</b>");
    expect(sent.text).toBe("Hello");
    expect(sent.template).toBe(undefined);
    expect(result.message_id).toBe("msg_456");
  });

  test("does not expose provider keys or select a provider", async () => {
    let sent: any;
    const client = clientWith((async (_url: string, init: RequestInit) => {
      sent = JSON.parse(init.body as string);
      return new Response(JSON.stringify({ message_id: "msg_1" }), { status: 200 });
    }) as typeof fetch);

    await client.email.send({ to: ["a@example.com"], subject: "x", text: "y" });
    expect("provider" in sent).toBe(false);
    expect("api_key" in sent).toBe(false);
  });

  test("surfaces permission and validation errors as ApiError", async () => {
    const forbidden = clientWith((async () =>
      new Response(JSON.stringify({ error: "forbidden" }), { status: 403 })) as typeof fetch);
    try {
      await forbidden.email.send({ to: ["a@example.com"], subject: "x", text: "y" });
      throw new Error("expected failure");
    } catch (error) {
      expect(error instanceof ApiError).toBe(true);
      expect((error as ApiError).status).toBe(403);
    }

    const badRequest = clientWith((async () =>
      new Response(JSON.stringify({ error: "invalid email request: template and raw content are mutually exclusive" }), { status: 400 })) as typeof fetch);
    try {
      await badRequest.email.send({
        to: ["a@example.com"], template: { id: "tpl" }, subject: "x", text: "y",
      });
      throw new Error("expected failure");
    } catch (error) {
      expect((error as ApiError).status).toBe(400);
    }
  });

  test("requires a configured project", async () => {
    const client = new Inthra({ apiKey: "inthra_test", baseUrl: "https://api.test" });
    let threw = false;
    try {
      await client.email.send({ to: ["a@example.com"], subject: "x", text: "y" });
    } catch (error) {
      threw = error instanceof Error;
    }
    expect(threw).toBe(true);
  });
});
