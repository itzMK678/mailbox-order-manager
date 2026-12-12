import { handle, ok, readJson } from "@/lib/api-response";
import { authService, setSessionCookie } from "@/auth/session";
import { homePathFor } from "@/auth/permissions";
import { loginSchema } from "@/validators/auth.schema";

export const POST = handle(async (req: Request) => {
  const { email, password } = loginSchema.parse(await readJson(req));
  const { user, token, expiresAt } = await authService.login(email, password);
  await setSessionCookie(token, expiresAt);
  return ok({ user, redirectTo: homePathFor(user.role) }, "Logged in");
});
