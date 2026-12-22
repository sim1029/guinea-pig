// Run one test without the UI:
//   node --experimental-strip-types src/agent/cli.ts <target_url> "<what to test>" [repo_url]
import { prisma } from '../db.ts';
import { startRun } from './harness.ts';

const [targetUrl, task, repoUrl] = process.argv.slice(2);
if (!targetUrl || !task) {
  console.error('usage: cli.ts <target_url> "<what to test>" [repo_url]');
  process.exit(2);
}

const { id } = await prisma.run.create({ data: { targetUrl, task, repoUrl } });
await startRun(id);
const run = await prisma.run.findUniqueOrThrow({ where: { id }, include: { _count: { select: { steps: true } } } });

console.log(`\nrun ${id}: ${run.status}, ${run._count.steps} steps recorded`);
if (run.error) console.log(`error: ${run.error}`);
if (run.summary) console.log(`\n${run.summary}`);
for (const f of (run.findings ?? []) as { severity: string; title: string; details: string }[]) {
  console.log(`\n[${f.severity}] ${f.title}\n${f.details}`);
}
await prisma.$disconnect();
