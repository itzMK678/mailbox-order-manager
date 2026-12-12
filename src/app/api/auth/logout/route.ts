import { cookies } from "next/headers";
import { handle, ok } from "@/lib/api-response";
import { SESSION_COOKIE, authService, clearSessionCookie } from "@/auth/session";

export const POST = handle(async () => {
  const store = await cookies();
  await authService.logout(store.get(SESSION_COOKIE)?.value);
  await clearSessionCookie();
  return ok(null, "Logged out");
});
