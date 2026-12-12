import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { ConflictError, ForbiddenError, InvalidTransitionError } from "@/lib/errors";
import { createAuthService } from "@/auth/auth.service";
import { hashPassword } from "@/auth/password";
import { createOrderService } from "@/services/order.service";
import { createRetryService } from "@/services/retry.service";
import { transitionOrder } from "@/state-machine/order-state-machine";
import type { AuthUser } from "@/repositories/user.repository";
import { makeUser, newKey, resetData, testPrisma } from "./helpers";

let db: PrismaClient;
let customer: AuthUser;
let admin: AuthUser;
const worker = { type: "WORKER" as const, id: "worker-1" };

async function newOrder(count = 3): Promise<string> {
  const { order } = await createOrderService(db).createOrder(
    customer,
    { domain: "acme.io", provider: "MICROSOFT", mailboxCount: count },
    newKey(),
  );
  return order.id;
}

beforeAll(() => {
  db = testPrisma();
});
afterAll(() => db.$disconnect());
beforeEach(async () => {
  await resetData(db);
  customer = await makeUser(db, "CUSTOMER", "c@test.dev");
  admin = await makeUser(db, "ADMIN", "a@test.dev");
});

describe("transitionOrder (database)", () => {
  it("applies a valid transition and writes the audit entry atomically", async () => {
    const id = await newOrder();
    const updated = await transitionOrder(db, { orderId: id, to: "PROVISIONING", actor: worker, description: "claimed" });
    expect(updated.status).toBe("PROVISIONING");
    const logs = await db.auditLog.findMany({ where: { orderId: id }, orderBy: { createdAt: "asc" } });
    expect(logs.at(-1)).toMatchObject({ previousStatus: "PENDING", newStatus: "PROVISIONING", actorType: "WORKER", actorId: "worker-1" });
  });

  it("rejects an invalid transition and leaves status and audit log untouched", async () => {
    const id = await newOrder();
    await expect(transitionOrder(db, { orderId: id, to: "ACTIVE", actor: worker, description: "skip" })).rejects.toBeInstanceOf(InvalidTransitionError);
    expect((await db.order.findUniqueOrThrow({ where: { id } })).status).toBe("PENDING");
    expect(await db.auditLog.count({ where: { orderId: id } })).toBe(1); // only the creation entry
  });

  it("rolls back the status change if the surrounding transaction fails (audit and status are atomic)", async () => {
    const id = await newOrder();
    await expect(
      db.$transaction(async (tx) => {
        await transitionOrder(tx, { orderId: id, to: "PROVISIONING", actor: worker, description: "x" });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect((await db.order.findUniqueOrThrow({ where: { id } })).status).toBe("PENDING");
    expect(await db.auditLog.count({ where: { orderId: id } })).toBe(1);
  });

  it("two simultaneous identical transitions: exactly one wins, one audit entry", async () => {
    const id = await newOrder();
    const attempt = () => transitionOrder(db, { orderId: id, to: "PROVISIONING", actor: worker, description: "race" });
    const results = await Promise.allSettled([attempt(), attempt(), attempt(), attempt()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results.filter((x) => x.status === "rejected")) {
      expect((r as PromiseRejectedResult).reason).toSatisfy(
        (e: unknown) => e instanceof ConflictError || e instanceof InvalidTransitionError,
      );
    }
    expect(await db.auditLog.count({ where: { orderId: id, newStatus: "PROVISIONING" } })).toBe(1);
  });
});

describe("admin retry", () => {
  async function failedOrderWithMixedMailboxes(): Promise<string> {
    const id = await newOrder(3);
    await transitionOrder(db, { orderId: id, to: "PROVISIONING", actor: worker, description: "claimed" });
    await db.mailbox.updateMany({ where: { orderId: id, mailboxNumber: { in: [1, 3] } }, data: { status: "ACTIVE" } });
    await db.mailbox.updateMany({ where: { orderId: id, mailboxNumber: 2 }, data: { status: "FAILED", failureReason: "Simulated failure" } });
    await transitionOrder(db, { orderId: id, to: "FAILED", actor: worker, description: "1 failed" });
    return id;
  }

  it("moves FAILED -> PENDING, resets only failed mailboxes, keeps ACTIVE ones, audits the actor", async () => {
    const id = await failedOrderWithMixedMailboxes();
    const { order, mailboxesReset } = await createRetryService(db).retryOrder(admin, id);
    expect(order.status).toBe("PENDING");
    expect(mailboxesReset).toBe(1);

    const boxes = await db.mailbox.findMany({ where: { orderId: id }, orderBy: { mailboxNumber: "asc" } });
    expect(boxes.map((b) => b.status)).toEqual(["ACTIVE", "PENDING", "ACTIVE"]);
    expect(boxes[1]?.failureReason).toBeNull();

    const last = await db.auditLog.findFirstOrThrow({ where: { orderId: id }, orderBy: { createdAt: "desc" } });
    expect(last).toMatchObject({ previousStatus: "FAILED", newStatus: "PENDING", actorType: "ADMIN", actorId: admin.id });
  });

  it("is admin-only", async () => {
    const id = await failedOrderWithMixedMailboxes();
    await expect(createRetryService(db).retryOrder(customer, id)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await db.order.findUniqueOrThrow({ where: { id } })).status).toBe("FAILED");
  });

  it.each(["PENDING", "ACTIVE"] as const)("cannot retry an order that is %s", async (status) => {
    const id = await newOrder(1);
    if (status === "ACTIVE") {
      await transitionOrder(db, { orderId: id, to: "PROVISIONING", actor: worker, description: "c" });
      await transitionOrder(db, { orderId: id, to: "ACTIVE", actor: worker, description: "d" });
    }
    await expect(createRetryService(db).retryOrder(admin, id)).rejects.toBeInstanceOf(InvalidTransitionError);
  });

  it("a double-click retry only succeeds once", async () => {
    const id = await failedOrderWithMixedMailboxes();
    const svc = createRetryService(db);
    const results = await Promise.allSettled([svc.retryOrder(admin, id), svc.retryOrder(admin, id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.auditLog.count({ where: { orderId: id, previousStatus: "FAILED", newStatus: "PENDING" } })).toBe(1);
  });
});

describe("sessions", () => {
  it("login creates a hashed session; logout revokes it server-side", async () => {
    await db.user.update({ where: { id: customer.id }, data: { passwordHash: await hashPassword("Secret123!") } });
    const auth = createAuthService(db);

    await expect(auth.login("c@test.dev", "wrong")).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    await expect(auth.login("nobody@test.dev", "Secret123!")).rejects.toMatchObject({ code: "UNAUTHENTICATED" });

    const { token } = await auth.login("c@test.dev", "Secret123!");
    const stored = await db.session.findFirstOrThrow();
    expect(stored.tokenHash).not.toBe(token); // raw token never stored
    expect((await auth.getUserFromToken(token))?.id).toBe(customer.id);

    await auth.logout(token);
    expect(await auth.getUserFromToken(token)).toBeNull(); // old cookie is useless
  });

  it("expired sessions are rejected", async () => {
    await db.user.update({ where: { id: customer.id }, data: { passwordHash: await hashPassword("Secret123!") } });
    const auth = createAuthService(db);
    const { token, expiresAt } = await auth.login("c@test.dev", "Secret123!");
    expect(await auth.getUserFromToken(token, new Date(expiresAt.getTime() + 1))).toBeNull();
  });
});
