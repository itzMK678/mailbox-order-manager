import type { ZodType } from "zod";
import { ValidationError } from "./errors";

/** Parses with a Zod schema; failures become a ValidationError (HTTP 400) with per-field details. */
export function parse<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new ValidationError(
    "Invalid request",
    result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
  );
}
