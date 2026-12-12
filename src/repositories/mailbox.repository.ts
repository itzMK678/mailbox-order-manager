import type { Db } from "@/lib/prisma";

export const mailboxRepository = {
  /** Creates numbered slots 1..count. The (orderId, mailboxNumber) unique index prevents duplicates. */
  createSlots(db: Db, orderId: string, count: number) {
    return db.mailbox.createMany({
      data: Array.from({ length: count }, (_, i) => ({ orderId, mailboxNumber: i + 1 })),
    });
  },

  listForOrder(db: Db, orderId: string) {
    return db.mailbox.findMany({ where: { orderId }, orderBy: { mailboxNumber: "asc" } });
  },

  /** Admin retry: only FAILED slots are reset; ACTIVE ones are untouched. */
  async resetFailedToPending(db: Db, orderId: string): Promise<number> {
    const r = await db.mailbox.updateMany({
      where: { orderId, status: "FAILED" },
      data: { status: "PENDING", failureReason: null },
    });
    return r.count;
  },
};
