/** The website or the API refused a request, or returned something unexpected. */
export class NetztransparenzError extends Error {
  override name = "NetztransparenzError";
  /** The HTTP status, if there was a response. */
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}
