import type { PrismaClient, Role } from "@prisma/client";
import { createPrismaClient } from "@/lib/prisma";
import type { AuthUser } from "@/repositories/user.repository";

export function testPrisma(): PrismaClient {
  return createPrismaClient(process.env.TEST_DATABASE_URL);
}

export async function resetData(db: PrismaClient): Promise<void> {
  await db.$executeRawUnsafe('TRUNCATE "AuditLog","Mailbox","Order","Session","User" RESTART IDENTITY CASCADE');
}

export async function makeUser(db: PrismaClient, role: Role, email: string): Promise<AuthUser> {
  const u = await db.user.create({
    data: { name: `${role} ${email}`, email, passwordHash: "x", role },
    select: { id: true, name: true, email: true, role: true },
  });
  return u;
}

let n = 0;
export const newKey = (): string => `test-key-${Date.now()}-${++n}`;
