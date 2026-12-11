import type {
  EmailPurpose,
  EmailTemplate,
  SaveEmailTemplateRequest,
} from "../types";
import type { RequestFn } from "../transport";

/**
 * Per-purpose authentication email template overrides. Requires an API key
 * created with the `email.templates` scope (dashboard account sessions with
 * `project.write` can use the same endpoints). Provider-managed templates
 * are referenced by ID only; Inthra never stores them.
 */
export class EmailTemplatesResource {
  constructor(private readonly request: RequestFn) {}

  /** Lists the effective template configuration for every purpose. */
  list(projectId: string, signal?: AbortSignal) {
    return this.request<{ templates: EmailTemplate[] }>({
      method: "GET",
      path: `/v1/projects/${projectId}/mail/templates`,
      signal,
    });
  }

  /** Saves one purpose override. Mode `default` removes any override. */
  save(projectId: string, purpose: EmailPurpose, params: SaveEmailTemplateRequest, signal?: AbortSignal) {
    return this.request<{ template: EmailTemplate }>({
      method: "PUT",
      path: `/v1/projects/${projectId}/mail/templates/${purpose}`,
      body: params,
      signal,
    }).then((res) => res.template);
  }

  /** Convenience wrapper for provider mode (for example a Resend template ID). */
  saveProviderTemplate(projectId: string, purpose: EmailPurpose, templateId: string, signal?: AbortSignal) {
    return this.save(projectId, purpose, { mode: "provider", provider_template_id: templateId }, signal);
  }

  /** Convenience wrapper for custom content mode. */
  saveCustom(
    projectId: string,
    purpose: EmailPurpose,
    content: { subject: string; html?: string; text?: string },
    signal?: AbortSignal,
  ) {
    return this.save(
      projectId,
      purpose,
      { mode: "custom", subject: content.subject, html_body: content.html, text_body: content.text },
      signal,
    );
  }

  /** Resets one purpose to the built-in default content. */
  delete(projectId: string, purpose: EmailPurpose, signal?: AbortSignal) {
    return this.request<void>({
      method: "DELETE",
      path: `/v1/projects/${projectId}/mail/templates/${purpose}`,
      signal,
    });
  }
}
