import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuthUser } from "@/repositories/user.repository";
import { createAuthService } from "./auth.service";
import { assertAuthenticated, assertRole, homePathFor } from "./permissions";

export const SESSION_COOKIE = "session";

export const authService = createAuthService(prisma);

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

/** Current user from the session cookie, or null. Memoized per request. */
export const getCurrentUser = cache(async (): Promise<AuthUser | null> => {
  const store = await cookies();
  return authService.getUserFromToken(store.get(SESSION_COOKIE)?.value);
});

/** For route handlers: throws 401 AppError when unauthenticated. */
export async function requireApiUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  assertAuthenticated(user);
  return user;
}

/** For route handlers: throws 401 / 403 AppError. */
export async function requireApiRole(role: Role): Promise<AuthUser> {
  const user = await getCurrentUser();
  assertRole(user, role);
  return user;
}

/** For server components/layouts: redirects instead of throwing. */
export async function requirePageRole(role: Role): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== role) redirect(homePathFor(user.role));
  return user;
}
