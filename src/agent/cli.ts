// Run one test without the UI:
//   node --experimental-strip-types src/agent/cli.ts <target_url> "<what to test>" [repo_url]
import { migrate, sql } from '../db.ts';
import { startRun } from './harness.ts';

const [targetUrl, task, repoUrl] = process.argv.slice(2);
if (!targetUrl || !task) {
  console.error('usage: cli.ts <target_url> "<what to test>" [repo_url]');
  process.exit(2);
}

await migrate();
const [{ id }] = await sql`insert into runs (target_url, repo_url, task) values (${targetUrl}, ${repoUrl ?? null}, ${task}) returning id`;
await startRun(Number(id)); // bigserial comes back from postgres.js as a string
const [run] = await sql`select status, summary, findings, error from runs where id = ${id}`;
const [{ n }] = await sql`select count(*)::int as n from steps where run_id = ${id}`;

console.log(`\nrun ${id}: ${run.status}, ${n} steps recorded`);
if (run.error) console.log(`error: ${run.error}`);
if (run.summary) console.log(`\n${run.summary}`);
for (const f of run.findings ?? []) console.log(`\n[${f.severity}] ${f.title}\n${f.details}`);
await sql.end();
