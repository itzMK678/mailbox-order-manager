import type { Role } from "@prisma/client";
import { AuthenticationError, ForbiddenError } from "@/lib/errors";
import type { AuthUser } from "@/repositories/user.repository";

export function isAdmin(user: AuthUser | { role: Role }): boolean {
  return user.role === "ADMIN";
}

/** Throws 401 when there is no user. */
export function assertAuthenticated(user: AuthUser | null): asserts user is AuthUser {
  if (!user) throw new AuthenticationError();
}

/** Throws 401 when unauthenticated, 403 when the role does not match. */
export function assertRole(user: AuthUser | null, role: Role): asserts user is AuthUser {
  assertAuthenticated(user);
  if (user.role !== role) throw new ForbiddenError(`${role.toLowerCase()} access required`);
}

export function homePathFor(role: Role): string {
  return role === "ADMIN" ? "/admin/dashboard" : "/customer/dashboard";
}
