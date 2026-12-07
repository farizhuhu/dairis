import type { z } from "zod";
import { HttpError } from "./context.js";

/** Validate a request body or query; throws a 400 with a readable message. */
export function parseInput<T extends z.ZodTypeAny>(schema: T, data: unknown, where = "body"): z.infer<T> {
  const r = schema.safeParse(data ?? {});
  if (r.success) return r.data;
  const msg = r.error.issues.map((i) => `${[where, ...i.path].join(".")}: ${i.message}`).join("; ");
  throw new HttpError(400, `Invalid request. ${msg}`);
}
