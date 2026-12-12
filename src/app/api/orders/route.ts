import { NextResponse } from "next/server";
import { handle, ok, readJson } from "@/lib/api-response";
import { requireApiRole } from "@/auth/session";
import { orderService } from "@/services/container";
import { customerListQuerySchema } from "@/validators/order.schema";

export const POST = handle(async (req: Request) => {
  const user = await requireApiRole("CUSTOMER");
  const body = await readJson(req);
  const { order, created } = await orderService.createOrder(user, body, req.headers.get("idempotency-key"));
  const res: NextResponse = ok(
    order,
    created ? "Order created" : "Order already exists for this Idempotency-Key",
    created ? 201 : 200,
  );
  if (!created) res.headers.set("Idempotent-Replayed", "true");
  return res;
});

export const GET = handle(async (req: Request) => {
  const user = await requireApiRole("CUSTOMER");
  const query = customerListQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  return ok(await orderService.listCustomerOrders(user, query));
});
