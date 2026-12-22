// Read by the Prisma CLI (migrate, generate, studio). The app itself connects in src/db.ts.
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: {
    url: process.env.DATABASE_URL ?? 'postgres://guinea:guinea@localhost:5432/guinea_pig',
  },
});
