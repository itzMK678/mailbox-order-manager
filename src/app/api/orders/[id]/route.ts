import { handle, ok } from "@/lib/api-response";
import { requireApiRole } from "@/auth/session";
import { orderService } from "@/services/container";
import { idParamSchema } from "@/validators/order.schema";

export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireApiRole("CUSTOMER");
  const id = idParamSchema.parse((await ctx.params).id);
  return ok(await orderService.getCustomerOrder(user, id));
});
