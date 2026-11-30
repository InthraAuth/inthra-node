import type {
  SendEmailRequest,
  SendEmailResponse,
  TemplateReference,
} from "../types";
import type { RequestFn } from "../transport";

/**
 * Transactional email. Requires an API key created with the `email.send`
 * scope. The provider and sender come from the project's email configuration.
 */
export class EmailResource {
  constructor(
    private readonly request: RequestFn,
    private readonly projectId?: string,
  ) {}

  private path(): string {
    if (!this.projectId) {
      throw new Error("projectId is required for transactional email");
    }
    return `/v1/projects/${this.projectId}/email/send`;
  }

  /** Sends with a provider-managed template or raw content. */
  send(params: SendEmailRequest, signal?: AbortSignal) {
    return this.request<SendEmailResponse>({
      method: "POST",
      path: this.path(),
      body: params,
      signal,
    });
  }

  /** Convenience wrapper for template mode. */
  sendTemplate(
    to: Array<string>,
    template: TemplateReference,
    signal?: AbortSignal,
  ) {
    return this.send({ to, template }, signal);
  }

  /** Convenience wrapper for raw content mode. */
  sendRaw(
    to: Array<string>,
    subject: string,
    html: string,
    text: string,
    signal?: AbortSignal,
  ) {
    return this.send({ to, subject, html, text }, signal);
  }
}
