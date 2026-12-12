import { describe, expect, it } from "vitest";
import type { ActorType, OrderStatus } from "@prisma/client";
import { ForbiddenError, InvalidTransitionError } from "@/lib/errors";
import { ALLOWED_TRANSITIONS, assertTransition, canTransition } from "@/state-machine/order-state-machine";

const STATUSES: OrderStatus[] = ["PENDING", "PROVISIONING", "ACTIVE", "FAILED"];
const worker = { type: "WORKER" as ActorType, id: null };
const admin = { type: "ADMIN" as ActorType, id: "a1" };
const customer = { type: "CUSTOMER" as ActorType, id: "c1" };

const ALLOWED: [OrderStatus, OrderStatus][] = [
  ["PENDING", "PROVISIONING"],
  ["PROVISIONING", "ACTIVE"],
  ["PROVISIONING", "FAILED"],
  ["FAILED", "PENDING"],
];
const isAllowed = (f: OrderStatus, t: OrderStatus) => ALLOWED.some(([a, b]) => a === f && b === t);
const ALL_PAIRS = STATUSES.flatMap((f) => STATUSES.map((t) => [f, t] as [OrderStatus, OrderStatus]));
const INVALID = ALL_PAIRS.filter(([f, t]) => !isAllowed(f, t));

describe("order state machine: allowed transitions", () => {
  it("transition table matches the specification exactly", () => {
    const actual = Object.entries(ALLOWED_TRANSITIONS).flatMap(([f, ts]) => ts.map((t) => `${f}->${t}`)).sort();
    expect(actual).toEqual(ALLOWED.map(([f, t]) => `${f}->${t}`).sort());
  });

  it.each([
    ["PENDING", "PROVISIONING", worker],
    ["PROVISIONING", "ACTIVE", worker],
    ["PROVISIONING", "FAILED", worker],
    ["FAILED", "PENDING", admin],
  ] as const)("%s -> %s is allowed for the right actor", (from, to, actor) => {
    expect(canTransition(from, to)).toBe(true);
    expect(() => assertTransition(from, to, actor)).not.toThrow();
  });
});

describe("order state machine: invalid transitions", () => {
  it("covers every non-allowed pair (12 of 16 including self-transitions)", () => {
    expect(INVALID).toHaveLength(12);
  });

  it.each(INVALID)("%s -> %s is rejected for every actor type", (from, to) => {
    for (const actor of [worker, admin, customer, { type: "SYSTEM" as ActorType, id: null }]) {
      expect(canTransition(from, to)).toBe(false);
      expect(() => assertTransition(from, to, actor)).toThrow(InvalidTransitionError);
    }
  });
});

describe("order state machine: authorization", () => {
  it("retry (FAILED -> PENDING) works for ADMIN", () => {
    expect(() => assertTransition("FAILED", "PENDING", admin)).not.toThrow();
  });

  it.each([
    ["customer", customer],
    ["worker", worker],
    ["system", { type: "SYSTEM" as ActorType, id: null }],
  ])("retry is forbidden for %s", (_name, actor) => {
    expect(() => assertTransition("FAILED", "PENDING", actor)).toThrow(ForbiddenError);
  });

  it.each([
    ["PENDING", "PROVISIONING"],
    ["PROVISIONING", "ACTIVE"],
    ["PROVISIONING", "FAILED"],
  ] as const)("%s -> %s cannot be forced by a customer or admin", (from, to) => {
    expect(() => assertTransition(from, to, customer)).toThrow(ForbiddenError);
    expect(() => assertTransition(from, to, admin)).toThrow(ForbiddenError);
  });
});

describe("order state machine: ACTIVE is terminal", () => {
  it("has no outgoing transitions", () => {
    expect(ALLOWED_TRANSITIONS.ACTIVE).toEqual([]);
  });

  it.each(STATUSES)("ACTIVE -> %s is rejected, even for admins", (to) => {
    expect(() => assertTransition("ACTIVE", to, admin)).toThrow(InvalidTransitionError);
  });

  it("error message explains that ACTIVE is terminal", () => {
    expect(() => assertTransition("ACTIVE", "PENDING", admin)).toThrow(/terminal/);
  });
});
