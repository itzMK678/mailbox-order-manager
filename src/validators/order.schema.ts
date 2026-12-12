import { z } from "zod";

export const MIN_MAILBOXES = 1;
export const MAX_MAILBOXES = 50;

const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const createOrderSchema = z.object({
  domain: z
    .string({ error: "Domain is required" })
    .trim()
    .toLowerCase()
    .regex(DOMAIN_RE, "Enter a valid domain, e.g. example.com"),
  provider: z.enum(["GOOGLE", "MICROSOFT"], { error: "Provider must be GOOGLE or MICROSOFT" }),
  mailboxCount: z
    .number({ error: "Mailbox count must be a number" })
    .int("Mailbox count must be a whole number")
    .min(MIN_MAILBOXES, `Minimum is ${MIN_MAILBOXES} mailbox`)
    .max(MAX_MAILBOXES, `Maximum is ${MAX_MAILBOXES} mailboxes`),
});
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const idempotencyKeySchema = z
  .string({ error: "Idempotency-Key header is required" })
  .trim()
  .min(8, "Idempotency-Key must be at least 8 characters")
  .max(128, "Idempotency-Key must be at most 128 characters")
  .regex(/^[A-Za-z0-9_-]+$/, "Idempotency-Key may contain only letters, digits, '-' and '_'");

export const idParamSchema = z.string().min(1).max(64);

const pagination = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
};

export const customerListQuerySchema = z.object({
  ...pagination,
  status: z.enum(["PENDING", "PROVISIONING", "ACTIVE", "FAILED"]).optional(),
});
export type CustomerListQuery = z.infer<typeof customerListQuerySchema>;

export const adminListQuerySchema = z.object({
  ...pagination,
  status: z.enum(["PENDING", "PROVISIONING", "ACTIVE", "FAILED"]).optional(),
  provider: z.enum(["GOOGLE", "MICROSOFT"]).optional(),
  q: z.string().trim().max(100).optional(),
});
export type AdminListQuery = z.infer<typeof adminListQuerySchema>;
