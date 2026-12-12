import "dotenv/config";
import { Role } from "@prisma/client";
import { createPrismaClient } from "../src/lib/prisma";
import { hashPassword } from "../src/auth/password";

// LOCAL DEVELOPMENT CREDENTIALS ONLY.
const USERS: { name: string; email: string; password: string; role: Role }[] = [
  { name: "Admin User", email: "admin@example.com", password: "Admin123!", role: Role.ADMIN },
  { name: "Demo Customer", email: "customer@example.com", password: "Customer123!", role: Role.CUSTOMER },
  { name: "Second Customer", email: "customer2@example.com", password: "Customer123!", role: Role.CUSTOMER },
];

async function main(): Promise<void> {
  const prisma = createPrismaClient();
  try {
    for (const u of USERS) {
      const passwordHash = await hashPassword(u.password);
      await prisma.user.upsert({
        where: { email: u.email },
        update: { name: u.name, passwordHash, role: u.role },
        create: { name: u.name, email: u.email, passwordHash, role: u.role },
      });
      console.log(`Seeded ${u.role}: ${u.email}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
