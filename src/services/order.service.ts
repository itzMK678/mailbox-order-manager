import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { assertRole } from "@/auth/permissions";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { parse } from "@/lib/validate";
import { auditRepository } from "@/repositories/audit.repository";
import { mailboxRepository } from "@/repositories/mailbox.repository";
import { orderRepository, type AdminOrderFilter } from "@/repositories/order.repository";
import type { AuthUser } from "@/repositories/user.repository";
import { recordOrderCreated } from "@/state-machine/order-state-machine";
import { createOrderSchema, idempotencyKeySchema, type CreateOrderInput } from "@/validators/order.schema";

export function hashRequest(input: CreateOrderInput): string {
  // Fixed key order => stable hash for the same logical request.
  const canonical = JSON.stringify([input.domain, input.provider, input.mailboxCount]);
  return createHash("sha256").update(canonical).digest("hex");
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

export function createOrderService(db: PrismaClient) {
  async function loadReplay(customerId: string, key: string, requestHash: string) {
    const existing = await orderRepository.findByIdempotencyKey(db, customerId, key);
    if (!existing) return null;
    if (existing.requestHash !== requestHash) {
      throw new ConflictError(
        "This Idempotency-Key was already used with a different request payload",
        "IDEMPOTENCY_KEY_REUSED",
      );
    }
    return existing;
  }

  return {
    /**
     * Creates an order (+ numbered mailbox slots + audit entry) atomically.
     * Idempotency is decided by the database: the unique index on
     * (customerId, idempotencyKey) means concurrent duplicates cannot both insert.
     * The loser gets P2002 and returns the winner's order.
     */
    async createOrder(actor: AuthUser, rawInput: unknown, rawKey: unknown) {
      assertRole(actor, "CUSTOMER");
      const input = parse(createOrderSchema, rawInput);
      const key = parse(idempotencyKeySchema, rawKey);
      const requestHash = hashRequest(input);

      // Fast path: replay of an already-completed request.
      const replay = await loadReplay(actor.id, key, requestHash);
      if (replay) return { order: replay, created: false };

      try {
        const order = await db.$transaction(async (tx) => {
          const created = await orderRepository.create(tx, {
            customerId: actor.id,
            domain: input.domain,
            provider: input.provider,
            mailboxCount: input.mailboxCount,
            idempotencyKey: key,
            requestHash,
          });
          await mailboxRepository.createSlots(tx, created.id, input.mailboxCount);
          await recordOrderCreated(
            tx,
            created.id,
            { type: "CUSTOMER", id: actor.id },
            `Order created for ${input.domain} (${input.mailboxCount} ${input.provider} mailbox${input.mailboxCount === 1 ? "" : "es"})`,
          );
          return created;
        });
        return { order, created: true };
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
        // A concurrent request with the same key committed first. The aborted
        // transaction rolled back everything, so just return the winner.
        const winner = await loadReplay(actor.id, key, requestHash);
        if (!winner) throw err; // unique violation on something else
        return { order: winner, created: false };
      }
    },

    /** Customer view: scoped to the caller. Someone else's order is indistinguishable from a missing one (404). */
    async getCustomerOrder(actor: AuthUser, orderId: string) {
      assertRole(actor, "CUSTOMER");
      const order = await orderRepository.findDetail(db, orderId, actor.id);
      if (!order) throw new NotFoundError("Order not found");
      const auditLogs = await auditRepository.listForOrder(db, order.id);
      return { ...order, auditLogs };
    },

    async listCustomerOrders(actor: AuthUser, query: { page: number; pageSize: number; status?: AdminOrderFilter["status"] }) {
      assertRole(actor, "CUSTOMER");
      return orderRepository.listForCustomer(db, actor.id, query);
    },

    async customerStats(actor: AuthUser) {
      assertRole(actor, "CUSTOMER");
      return orderRepository.statusCounts(db, actor.id);
    },

    async getAdminOrder(actor: AuthUser, orderId: string) {
      assertRole(actor, "ADMIN");
      const order = await orderRepository.findDetail(db, orderId);
      if (!order) throw new NotFoundError("Order not found");
      const auditLogs = await auditRepository.listForOrder(db, order.id);
      return { ...order, auditLogs };
    },

    async listAdminOrders(actor: AuthUser, filter: AdminOrderFilter) {
      assertRole(actor, "ADMIN");
      return orderRepository.listForAdmin(db, filter);
    },

    async adminStats(actor: AuthUser) {
      assertRole(actor, "ADMIN");
      return orderRepository.statusCounts(db);
    },
  };
}

export type OrderService = ReturnType<typeof createOrderService>;
