import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { migrate, sql } from './db.ts';
import { startRun } from './agent/harness.ts';

const PORT = Number(process.env.PORT ?? 3000);
const MAX_BODY_BYTES = 1024 * 1024;
const STATIC: Record<string, [string, string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer);
    if ((bytes += buf.length) > MAX_BODY_BYTES) throw new HttpError(413, 'Request body too large');
    chunks.push(buf);
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new HttpError(400, 'Expected a JSON object');
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'Invalid JSON body');
  }
}

function parseId(raw: string): number {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(400, 'Invalid id');
  return id;
}

// Mask API keys so the raw secret never leaves the server.
function maskKey(key: string): string {
  if (key.length <= 4) return '••••';
  if (key.length <= 12) return `…${key.slice(-4)}`;
  return `${key.slice(0, 7)}…${key.slice(-4)}`;
}

// Sniff PNG or JPEG from magic bytes since steps.screenshot stores raw bytea.
function sniffImageType(buf: Uint8Array): string {
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  return 'application/octet-stream';
}

async function getApiKeyStatus(): Promise<{ hasApiKey: boolean; apiKeyHint: string | null }> {
  const [row] = await sql<{ value: string }[]>`select value from settings where key = 'anthropic_api_key'`;
  // Match harness fallback order: DB setting first, then env var.
  const key = (row?.value || process.env.ANTHROPIC_API_KEY || '').trim();
  return { hasApiKey: key.length > 0, apiKeyHint: key ? maskKey(key) : null };
}

async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const method = req.method ?? 'GET';
  const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;

  if (method === 'GET' && pathname in STATIC) {
    const [file, type] = STATIC[pathname];
    res.writeHead(200, { 'Content-Type': type });
    res.end(await readFile(new URL(`./ui/${file}`, import.meta.url)));
    return;
  }

  if (method === 'GET' && pathname === '/api/settings') {
    return sendJson(res, 200, await getApiKeyStatus());
  }

  if (method === 'PUT' && pathname === '/api/settings') {
    const body = await readJson(req);
    const key = typeof body.anthropicApiKey === 'string' ? body.anthropicApiKey.trim() : '';
    if (!key) throw new HttpError(400, 'anthropicApiKey is required');
    await sql`
      insert into settings (key, value) values ('anthropic_api_key', ${key})
      on conflict (key) do update set value = excluded.value
    `;
    return sendJson(res, 200, await getApiKeyStatus());
  }

  if (method === 'GET' && pathname === '/api/runs') {
    const rows = await sql`select id, created_at, target_url, task, status from runs order by created_at desc, id desc`;
    return sendJson(res, 200, rows.map((r) => ({ ...r, id: Number(r.id) })));
  }

  if (method === 'POST' && pathname === '/api/runs') {
    const body = await readJson(req);
    const targetUrl = typeof body.targetUrl === 'string' ? body.targetUrl.trim() : '';
    const repoUrl = typeof body.repoUrl === 'string' && body.repoUrl.trim() ? body.repoUrl.trim() : null;
    const task = typeof body.task === 'string' ? body.task.trim() : '';
    if (!targetUrl || !task) throw new HttpError(400, 'targetUrl and task are required');
    let parsedUrl: URL;
    try { parsedUrl = new URL(targetUrl); } catch { throw new HttpError(400, 'Invalid targetUrl'); }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new HttpError(400, 'targetUrl must use http or https');
    }

    const [row] = await sql<{ id: string }[]>`
      insert into runs (target_url, repo_url, task) values (${targetUrl}, ${repoUrl}, ${task}) returning id
    `;
    // postgres returns bigserial as string; normalize to number for the harness contract.
    const id = Number(row.id);

    // Fire-and-forget: the harness owns the run lifecycle via DB rows.
    void Promise.resolve().then(() => startRun(id)).catch(async (err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      await sql`
        update runs set status = 'error', error = ${message}, finished_at = now() where id = ${id}
      `.catch((dbErr) => console.error('Failed to record run error:', dbErr));
    });
    return sendJson(res, 201, { id });
  }

  const runMatch = pathname.match(/^\/api\/runs\/(\d+)$/);
  if (method === 'GET' && runMatch) {
    const runId = parseId(runMatch[1]);
    const [run] = await sql`
      select id, created_at, target_url, repo_url, task, status, summary, findings, error, finished_at
      from runs where id = ${runId}
    `;
    if (!run) throw new HttpError(404, 'Run not found');
    const steps = await sql`
      select id, idx, created_at, kind, action, text, (coalesce(octet_length(screenshot), 0) > 0) as "hasScreenshot"
      from steps where run_id = ${runId} order by idx asc, id asc
    `;
    return sendJson(res, 200, { ...run, id: Number(run.id), steps: steps.map((s) => ({ ...s, id: Number(s.id) })) });
  }

  const shotMatch = pathname.match(/^\/api\/runs\/(\d+)\/steps\/(\d+)\/screenshot$/);
  if (method === 'GET' && shotMatch) {
    const [row] = await sql<{ screenshot: Uint8Array | null }[]>`
      select screenshot from steps where id = ${parseId(shotMatch[2])} and run_id = ${parseId(shotMatch[1])}
    `;
    if (!row?.screenshot?.length) throw new HttpError(404, 'Screenshot not found');
    res.writeHead(200, {
      'Content-Type': sniffImageType(row.screenshot),
      // Step screenshots are immutable; cache so 2s polling avoids re-fetching thumbnails.
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
    res.end(row.screenshot);
    return;
  }

  throw new HttpError(404, 'Not found');
}

await migrate();

createServer((req, res) => {
  void handleRequest(req, res).catch((err: unknown) => {
    if (res.headersSent) return res.end();
    if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
    console.error(err);
    sendJson(res, 500, { error: 'Internal server error' });
  });
}).listen(PORT, () => console.log(`Guinea Pig listening on http://localhost:${PORT}`));
