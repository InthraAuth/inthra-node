/** Error returned when the API responds with a non success status. */
export class ApiError extends Error {
  /** HTTP status code returned by the API. */
  readonly status: number;

  /** Creates an API error with the given status and message. */
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** Error returned when an access token fails local verification. */
export class TokenVerificationError extends Error {
  /** Creates a verification error describing the failed check. */
  constructor(message: string) {
    super(message);
    this.name = "TokenVerificationError";
  }
}
