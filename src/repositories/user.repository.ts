import type { Role } from "@prisma/client";
import type { Db } from "@/lib/prisma";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

const publicSelect = { id: true, name: true, email: true, role: true } as const;

export const userRepository = {
  findByEmailWithHash(db: Db, email: string) {
    return db.user.findUnique({ where: { email } });
  },

  findPublicById(db: Db, id: string): Promise<AuthUser | null> {
    return db.user.findUnique({ where: { id }, select: publicSelect });
  },
};
