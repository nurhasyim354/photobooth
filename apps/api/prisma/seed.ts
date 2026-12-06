import { PrismaClient, UserRole } from "@prisma/client";
import * as argon2 from "argon2";
import { v7 as uuidv7 } from "uuid";

const prisma = new PrismaClient();

async function main() {
  const email = (process.env.SEED_OWNER_EMAIL ?? "owner@photobooth.local").toLowerCase();
  const password = process.env.SEED_OWNER_PASSWORD ?? "GantiSandi123";
  const name = process.env.SEED_OWNER_NAME ?? "Pemilik";
  const org =
    (await prisma.organization.findUnique({ where: { slug: "photobooth" } })) ??
    (await prisma.organization.create({
      data: { id: uuidv7(), name: "Photobooth", slug: "photobooth" },
    }));
  const existing = await prisma.user.findFirst({ where: { organizationId: org.id, email } });
  if (!existing) {
    await prisma.user.create({
      data: {
        id: uuidv7(),
        organizationId: org.id,
        email,
        name,
        role: UserRole.owner,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      },
    });
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
