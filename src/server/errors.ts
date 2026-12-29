/** A problem the user can fix. The message is shown to them as written. */
export class AppError extends Error {
  constructor(
    message: string,
    readonly code: string = "INVALID",
    readonly status: number = 400,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const notFound = (what: string) => new AppError(`${what} was not found.`, "NOT_FOUND", 404);
