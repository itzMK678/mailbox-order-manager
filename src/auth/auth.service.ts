import { createHmac, randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { AuthenticationError } from "@/lib/errors";
import { userRepository, type AuthUser } from "@/repositories/user.repository";
import { sessionRepository } from "@/repositories/session.repository";
import { DUMMY_HASH, verifyPassword } from "./password";

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function sessionSecret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set and at least 32 characters");
  return s;
}

/** Only this hash is stored in the DB; a DB leak does not reveal usable cookies. */
export function hashToken(token: string): string {
  return createHmac("sha256", sessionSecret()).update(token).digest("hex");
}

export interface LoginResult {
  user: AuthUser;
  token: string;
  expiresAt: Date;
}

export function createAuthService(db: PrismaClient) {
  return {
    async login(email: string, password: string, now = new Date()): Promise<LoginResult> {
      const record = await userRepository.findByEmailWithHash(db, email);
      // Always run bcrypt so response time does not reveal whether the email exists.
      const valid = await verifyPassword(password, record?.passwordHash ?? DUMMY_HASH);
      if (!record || !valid) throw new AuthenticationError("Invalid email or password");

      const token = randomBytes(32).toString("base64url");
      const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
      await sessionRepository.create(db, { tokenHash: hashToken(token), userId: record.id, expiresAt });

      return { user: { id: record.id, name: record.name, email: record.email, role: record.role }, token, expiresAt };
    },

    async logout(token: string | undefined): Promise<void> {
      if (token) await sessionRepository.deleteByTokenHash(db, hashToken(token));
    },

    async getUserFromToken(token: string | undefined, now = new Date()): Promise<AuthUser | null> {
      if (!token) return null;
      return sessionRepository.findUserByTokenHash(db, hashToken(token), now);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
