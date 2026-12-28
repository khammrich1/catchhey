import { z } from "zod";
import { AppError } from "./errors";

/** Wraps an API route so every failure comes back as { error: { code, message, details } }. */
export function route<Args extends unknown[]>(handler: (request: Request, ...args: Args) => Promise<Response>) {
  return async (request: Request, ...args: Args) => {
    try {
      return await handler(request, ...args);
    } catch (error) {
      if (error instanceof AppError) {
        const { code, message, details, status } = error;
        return Response.json({ error: { code, message, details } }, { status });
      }
      if (error instanceof z.ZodError) {
        return Response.json(
          { error: { code: "INVALID", message: z.prettifyError(error), details: error.issues } },
          { status: 400 },
        );
      }
      console.error(error);
      return Response.json(
        { error: { code: "INTERNAL", message: "Something went wrong on the server." } },
        { status: 500 },
      );
    }
  };
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new AppError("The request body must be valid JSON.");
  }
}
