import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { createOrderService } from "@/services/order.service";
import type { AuthUser } from "@/repositories/user.repository";
import { makeUser, newKey, resetData, testPrisma } from "./helpers";

let db: PrismaClient;
let svc: ReturnType<typeof createOrderService>;
let customer: AuthUser;
let other: AuthUser;
let admin: AuthUser;

const valid = { domain: "Example.com ", provider: "GOOGLE", mailboxCount: 3 };

beforeAll(() => {
  db = testPrisma();
  svc = createOrderService(db);
});
afterAll(() => db.$disconnect());
beforeEach(async () => {
  await resetData(db);
  customer = await makeUser(db, "CUSTOMER", "c1@test.dev");
  other = await makeUser(db, "CUSTOMER", "c2@test.dev");
  admin = await makeUser(db, "ADMIN", "admin@test.dev");
});

describe("order creation", () => {
  it("creates a PENDING order with numbered mailbox slots and an audit entry", async () => {
    const { order, created } = await svc.createOrder(customer, valid, newKey());
    expect(created).toBe(true);
    expect(order).toMatchObject({ domain: "example.com", provider: "GOOGLE", mailboxCount: 3, status: "PENDING", customerId: customer.id });

    const mailboxes = await db.mailbox.findMany({ where: { orderId: order.id }, orderBy: { mailboxNumber: "asc" } });
    expect(mailboxes.map((m) => m.mailboxNumber)).toEqual([1, 2, 3]);
    expect(mailboxes.every((m) => m.status === "PENDING" && m.failureReason === null)).toBe(true);

    const audit = await db.auditLog.findMany({ where: { orderId: order.id } });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ previousStatus: null, newStatus: "PENDING", actorType: "CUSTOMER", actorId: customer.id });
  });

  it("accepts the boundary quantities 1 and 50", async () => {
    const one = await svc.createOrder(customer, { ...valid, mailboxCount: 1 }, newKey());
    const fifty = await svc.createOrder(customer, { ...valid, mailboxCount: 50 }, newKey());
    expect(await db.mailbox.count({ where: { orderId: one.order.id } })).toBe(1);
    expect(await db.mailbox.count({ where: { orderId: fifty.order.id } })).toBe(50);
  });
});

describe("idempotency", () => {
  it("returns the existing order for a repeated key without creating another", async () => {
    const key = newKey();
    const first = await svc.createOrder(customer, valid, key);
    const second = await svc.createOrder(customer, valid, key);
    expect(second.created).toBe(false);
    expect(second.order.id).toBe(first.order.id);
    expect(await db.order.count()).toBe(1);
    expect(await db.mailbox.count()).toBe(3);
    expect(await db.auditLog.count()).toBe(1);
  });

  it("handles 15 concurrent requests with the same key: exactly one order", async () => {
    const key = newKey();
    const results = await Promise.all(Array.from({ length: 15 }, () => svc.createOrder(customer, valid, key)));
    expect(new Set(results.map((r) => r.order.id)).size).toBe(1);
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(await db.order.count()).toBe(1);
    expect(await db.mailbox.count()).toBe(3); // slots were not duplicated
    expect(await db.auditLog.count()).toBe(1);
  });

  it("rejects the same key reused with a different payload (409)", async () => {
    const key = newKey();
    await svc.createOrder(customer, valid, key);
    await expect(svc.createOrder(customer, { ...valid, mailboxCount: 4 }, key)).rejects.toMatchObject({
      code: "IDEMPOTENCY_KEY_REUSED",
    });
    await expect(svc.createOrder(customer, { ...valid, mailboxCount: 4 }, key)).rejects.toBeInstanceOf(ConflictError);
    expect(await db.order.count()).toBe(1);
  });

  it("scopes keys per customer: the same key for two customers makes two orders", async () => {
    const key = newKey();
    const a = await svc.createOrder(customer, valid, key);
    const b = await svc.createOrder(other, valid, key);
    expect(a.order.id).not.toBe(b.order.id);
    expect(await db.order.count()).toBe(2);
  });

  it("is enforced by the database even if the service is bypassed", async () => {
    const key = newKey();
    const { order } = await svc.createOrder(customer, valid, key);
    await expect(
      db.order.create({
        data: { customerId: customer.id, domain: "x.com", provider: "GOOGLE", mailboxCount: 1, idempotencyKey: key, requestHash: "h" },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(db.mailbox.create({ data: { orderId: order.id, mailboxNumber: 1 } })).rejects.toMatchObject({ code: "P2002" });
  });
});

describe("validation", () => {
  const bad: [string, unknown][] = [
    ["quantity 0", { ...valid, mailboxCount: 0 }],
    ["quantity 51", { ...valid, mailboxCount: 51 }],
    ["fractional quantity", { ...valid, mailboxCount: 2.5 }],
    ["string quantity", { ...valid, mailboxCount: "3" }],
    ["invalid domain", { ...valid, domain: "not a domain" }],
    ["domain without TLD", { ...valid, domain: "localhost" }],
    ["unknown provider", { ...valid, provider: "YAHOO" }],
    ["missing domain", { provider: "GOOGLE", mailboxCount: 1 }],
  ];

  it.each(bad)("rejects %s and creates nothing", async (_name, body) => {
    await expect(svc.createOrder(customer, body, newKey())).rejects.toBeInstanceOf(ValidationError);
    expect(await db.order.count()).toBe(0);
  });

  it.each([undefined, null, "short", "has spaces in it!!"])("rejects invalid idempotency key %j", async (key) => {
    await expect(svc.createOrder(customer, valid, key)).rejects.toBeInstanceOf(ValidationError);
    expect(await db.order.count()).toBe(0);
  });
});

describe("authorization", () => {
  it("admins cannot create orders", async () => {
    await expect(svc.createOrder(admin, valid, newKey())).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("a customer cannot read another customer's order by ID (404, not 403)", async () => {
    const { order } = await svc.createOrder(customer, valid, newKey());
    await expect(svc.getCustomerOrder(other, order.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(svc.getCustomerOrder(customer, order.id)).resolves.toMatchObject({ id: order.id });
  });

  it("customer lists only show their own orders; admin sees all with customer info", async () => {
    await svc.createOrder(customer, valid, newKey());
    await svc.createOrder(other, valid, newKey());
    const mine = await svc.listCustomerOrders(customer, { page: 1, pageSize: 10 });
    expect(mine.total).toBe(1);
    expect(mine.items.every((o) => o.customerId === customer.id)).toBe(true);

    const all = await svc.listAdminOrders(admin, { page: 1, pageSize: 10 });
    expect(all.total).toBe(2);
    expect(all.items[0]?.customer.email).toMatch(/@test\.dev$/);
  });

  it("customers cannot use admin service methods", async () => {
    await expect(svc.listAdminOrders(customer, { page: 1, pageSize: 10 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(svc.getAdminOrder(customer, "x")).rejects.toBeInstanceOf(ForbiddenError);
  });
});
