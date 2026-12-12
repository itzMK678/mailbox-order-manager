import type { ActorType, OrderStatus } from "@prisma/client";
import type { Db } from "@/lib/prisma";

export interface CreateAuditInput {
  orderId: string;
  previousStatus: OrderStatus | null;
  newStatus: OrderStatus;
  actor: { type: ActorType; id: string | null };
  description: string;
}

export const auditRepository = {
  create(db: Db, input: CreateAuditInput) {
    return db.auditLog.create({
      data: {
        orderId: input.orderId,
        previousStatus: input.previousStatus,
        newStatus: input.newStatus,
        actorId: input.actor.id,
        actorType: input.actor.type,
        description: input.description,
      },
    });
  },

  /** Chronological timeline with the actor's display name resolved. */
  async listForOrder(db: Db, orderId: string) {
    const logs = await db.auditLog.findMany({ where: { orderId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    const ids = [...new Set(logs.map((l) => l.actorId).filter((x): x is string => x !== null))];
    const users = ids.length
      ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : [];
    const names = new Map(users.map((u) => [u.id, u.name]));
    return logs.map((l) => ({ ...l, actorName: l.actorId ? (names.get(l.actorId) ?? null) : null }));
  },
};
