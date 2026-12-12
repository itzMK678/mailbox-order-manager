import type { PrismaClient } from "@prisma/client";
import { assertRole } from "@/auth/permissions";
import { mailboxRepository } from "@/repositories/mailbox.repository";
import type { AuthUser } from "@/repositories/user.repository";
import { transitionOrder } from "@/state-machine/order-state-machine";

export function createRetryService(db: PrismaClient) {
  return {
    /**
     * Admin retry: FAILED -> PENDING, and only FAILED mailbox slots are reset.
     * Successful (ACTIVE) mailboxes are preserved. Both steps share one
     * transaction, so the order never sits in PENDING with stale FAILED slots.
     */
    async retryOrder(actor: AuthUser, orderId: string) {
      assertRole(actor, "ADMIN");
      return db.$transaction(async (tx) => {
        // The state machine validates FAILED -> PENDING and admin-only access,
        // and uses compare-and-set so a double-click cannot retry twice.
        const order = await transitionOrder(tx, {
          orderId,
          to: "PENDING",
          actor: { type: "ADMIN", id: actor.id },
          description: "Admin retry requested; failed mailboxes re-queued",
          patch: { lockedBy: null, leaseExpiresAt: null },
        });
        const reset = await mailboxRepository.resetFailedToPending(tx, orderId);
        return { order, mailboxesReset: reset };
      });
    },
  };
}

export type RetryService = ReturnType<typeof createRetryService>;
