import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AppError, ValidationError } from "./errors";
import { logger } from "./logger";

export interface SuccessBody<T> {
  success: true;
  data: T;
  message: string;
}
export interface ErrorBody {
  success: false;
  error: { code: string; message: string; details?: unknown };
}

export function ok<T>(data: T, message = "Operation completed", status = 200): NextResponse<SuccessBody<T>> {
  return NextResponse.json({ success: true as const, data, message }, { status });
}

export function errorResponse(err: unknown): NextResponse<ErrorBody> {
  if (err instanceof ZodError) {
    const v = new ValidationError("Invalid request", err.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
    return errorResponse(v);
  }
  if (err instanceof AppError) {
    return NextResponse.json(
      { success: false as const, error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } },
      { status: err.status },
    );
  }
  logger.error("Unhandled error", { error: err instanceof Error ? err.stack : String(err) });
  return NextResponse.json(
    { success: false as const, error: { code: "INTERNAL_ERROR", message: "Something went wrong" } },
    { status: 500 },
  );
}

/** Wraps a handler so thrown AppErrors / ZodErrors become envelope responses. */
export function handle<A extends unknown[]>(
  fn: (...args: A) => Promise<NextResponse>,
): (...args: A) => Promise<NextResponse> {
  return async (...args: A) => {
    try {
      return await fn(...args);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

/** Parses a JSON body; malformed JSON becomes a 400 rather than a 500. */
export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ValidationError("Request body must be valid JSON");
  }
}
