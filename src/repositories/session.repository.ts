import type { Db } from "@/lib/prisma";
import type { AuthUser } from "./user.repository";

export const sessionRepository = {
  create(db: Db, data: { tokenHash: string; userId: string; expiresAt: Date }) {
    return db.session.create({ data });
  },

  async findUserByTokenHash(db: Db, tokenHash: string, now: Date): Promise<AuthUser | null> {
    const session = await db.session.findUnique({
      where: { tokenHash },
      select: { expiresAt: true, user: { select: { id: true, name: true, email: true, role: true } } },
    });
    if (!session || session.expiresAt <= now) return null;
    return session.user;
  },

  async deleteByTokenHash(db: Db, tokenHash: string): Promise<void> {
    await db.session.deleteMany({ where: { tokenHash } });
  },

  async deleteExpired(db: Db, now: Date): Promise<number> {
    const r = await db.session.deleteMany({ where: { expiresAt: { lte: now } } });
    return r.count;
  },
};
