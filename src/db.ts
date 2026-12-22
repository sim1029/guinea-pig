// The only database module. Everyone imports `prisma` from here.
// Schema: prisma/schema.prisma. Client is generated into src/generated/prisma (`npm run db:generate`).
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.ts';

export const prisma = new PrismaClient({
  // Prisma 7 talks to Postgres through the plain `pg` driver instead of its old Rust engine.
  adapter: new PrismaPg({
    connectionString: process.env.DATABASE_URL ?? 'postgres://guinea:guinea@localhost:5432/guinea_pig',
  }),
});
