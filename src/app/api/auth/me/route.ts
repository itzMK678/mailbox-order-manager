import { handle, ok } from "@/lib/api-response";
import { requireApiUser } from "@/auth/session";

export const GET = handle(async () => {
  const user = await requireApiUser();
  return ok({ user });
});
