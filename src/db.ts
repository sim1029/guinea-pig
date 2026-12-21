// The only database module. Everyone imports `sql` from here.
// `postgres` (porsager/postgres) uses tagged templates: sql`select * from runs where id = ${id}`
// — values are parameterized automatically, so this is injection-safe.
import postgres from 'postgres';
import { readFile } from 'node:fs/promises';

export const sql = postgres(
  process.env.DATABASE_URL ?? 'postgres://guinea:guinea@localhost:5432/guinea_pig',
);

// Apply db/schema.sql. It is idempotent, so we just run it on every boot.
export async function migrate(): Promise<void> {
  const schema = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
  await sql.unsafe(schema);
}
