import type { ActorType, Order, OrderStatus, Prisma, PrismaClient } from "@prisma/client";
import { ConflictError, ForbiddenError, InvalidTransitionError, NotFoundError } from "@/lib/errors";
import type { Db } from "@/lib/prisma";
import { auditRepository } from "@/repositories/audit.repository";

export interface Actor {
  type: ActorType;
  id: string | null;
}

/** The complete transition table. ACTIVE is terminal (no outgoing edges). */
export const ALLOWED_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  PENDING: ["PROVISIONING"],
  PROVISIONING: ["ACTIVE", "FAILED"],
  ACTIVE: [],
  FAILED: ["PENDING"],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/**
 * Pure validation: is this transition allowed, and may this actor perform it?
 *  - FAILED -> PENDING (retry) is ADMIN only.
 *  - Every other transition is system-driven (WORKER or SYSTEM); customers and
 *    admins cannot force an order to PROVISIONING / ACTIVE / FAILED.
 */
export function assertTransition(from: OrderStatus, to: OrderStatus, actor: Actor): void {
  if (!canTransition(from, to)) {
    const hint = from === "ACTIVE" ? " ACTIVE is a terminal status." : "";
    throw new InvalidTransitionError(`Cannot change order status from ${from} to ${to}.${hint}`);
  }
  if (from === "FAILED" && to === "PENDING") {
    if (actor.type !== "ADMIN") throw new ForbiddenError("Only an admin can retry a failed order");
    return;
  }
  if (actor.type !== "WORKER" && actor.type !== "SYSTEM") {
    throw new ForbiddenError(`Only the provisioning worker can move an order from ${from} to ${to}`);
  }
}

export interface TransitionInput {
  orderId: string;
  to: OrderStatus;
  actor: Actor;
  description: string;
  /** Extra order columns to set atomically with the status (worker lease fields only). */
  patch?: Pick<Prisma.OrderUpdateManyMutationInput, "lockedBy" | "leaseExpiresAt">;
}

type Transactable = Db & { $transaction?: unknown };

/**
 * The ONLY function that changes Order.status.
 * Validates the transition, applies it with a compare-and-set on the current
 * status, and writes the audit entry in the same transaction.
 * Pass a PrismaClient (a transaction is opened) or an existing transaction client.
 */
export async function transitionOrder(db: Db, input: TransitionInput): Promise<Order> {
  const run = async (tx: Db): Promise<Order> => {
    const current = await tx.order.findUnique({ where: { id: input.orderId }, select: { status: true } });
    if (!current) throw new NotFoundError("Order not found");

    assertTransition(current.status, input.to, input.actor);

    // Compare-and-set: only succeeds if nobody changed the status since we read it.
    const updated = await tx.order.updateMany({
      where: { id: input.orderId, status: current.status },
      data: { status: input.to, ...input.patch },
    });
    if (updated.count !== 1) throw new ConflictError("Order status was changed by another process; please retry");

    await auditRepository.create(tx, {
      orderId: input.orderId,
      previousStatus: current.status,
      newStatus: input.to,
      actor: input.actor,
      description: input.description,
    });
    return tx.order.findUniqueOrThrow({ where: { id: input.orderId } });
  };

  const maybeClient = db as Transactable;
  if (typeof maybeClient.$transaction === "function") {
    return (db as PrismaClient).$transaction((tx) => run(tx));
  }
  return run(db);
}

/** Audit entry for order creation (no previous status). Not a transition. */
export function recordOrderCreated(db: Db, orderId: string, actor: Actor, description: string) {
  return auditRepository.create(db, { orderId, previousStatus: null, newStatus: "PENDING", actor, description });
}

/**
 * Audit entry for an event that does not change status (e.g. lease takeover).
 * previousStatus === newStatus makes it visible in the timeline without
 * pretending a transition happened.
 */
export function recordOrderEvent(db: Db, orderId: string, status: OrderStatus, actor: Actor, description: string) {
  return auditRepository.create(db, { orderId, previousStatus: status, newStatus: status, actor, description });
}
