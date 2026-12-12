import { handle, ok } from "@/lib/api-response";
import { requireApiRole } from "@/auth/session";
import { orderService } from "@/services/container";
import { adminListQuerySchema } from "@/validators/order.schema";

export const GET = handle(async (req: Request) => {
  const user = await requireApiRole("ADMIN");
  const query = adminListQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  return ok(await orderService.listAdminOrders(user, query));
});
