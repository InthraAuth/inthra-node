import type {
  ForgotPasswordRequest,
  PasswordResetRequest,
  RecoveryMessageResponse,
} from "../types";
import type { RequestFn } from "../transport";

/**
 * Password recovery. The emailed link points at the customer's own frontend;
 * pass the token from that link to {@link reset}.
 */
export class RecoveryResource {
  constructor(
    private readonly request: RequestFn,
    private readonly projectId?: string,
  ) {}

  private path(action: string): string {
    if (!this.projectId) {
      throw new Error("projectId is required for password recovery");
    }
    return `/v1/projects/${this.projectId}/password/${action}`;
  }

  /** Requests a reset link. The response never reveals account existence. */
  requestReset(params: ForgotPasswordRequest, signal?: AbortSignal) {
    return this.request<RecoveryMessageResponse>({
      method: "POST",
      path: this.path("forgot"),
      body: { email: params.email },
      signal,
    });
  }

  /** Consumes the single-use token, sets a new password and revokes sessions. */
  reset(params: PasswordResetRequest, signal?: AbortSignal) {
    return this.request<RecoveryMessageResponse>({
      method: "POST",
      path: this.path("reset"),
      body: { token: params.token, new_password: params.new_password },
      signal,
    });
  }
}
