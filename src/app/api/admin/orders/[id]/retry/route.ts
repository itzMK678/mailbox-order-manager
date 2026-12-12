import { handle, ok } from "@/lib/api-response";
import { requireApiRole } from "@/auth/session";
import { retryService } from "@/services/container";
import { idParamSchema } from "@/validators/order.schema";

export const POST = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireApiRole("ADMIN");
  const id = idParamSchema.parse((await ctx.params).id);
  return ok(await retryService.retryOrder(user, id), "Order queued for retry");
});
