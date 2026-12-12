import bcrypt from "bcryptjs";

const COST = 10;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, COST);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

// Pre-computed hash used to equalize timing when the email is unknown.
export const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", COST);
