# Guinea Pig — notes for humans and coding agents

Guinea Pig is QA for agents: you describe a feature, an AI agent drives your
running app through screenshots (computer use), and you get back a recorded
session plus a findings report.

## Principles

- **Minimal.** Few dependencies, no frameworks. If the standard library can do
  it, use the standard library. Readability beats cleverness.
- **Build only what is asked.** No speculative features, abstractions, or
  config knobs.
- **One way to do things.** Reuse `src/db.ts`; don't add a second DB client,
  ORM, router, or bundler.

## Stack (and why)

| Concern  | Choice                                  | Instead of            |
|----------|-----------------------------------------|-----------------------|
| Runtime  | Node ≥22.9 running `.ts` directly (`--experimental-strip-types`) | a build step (tsc/esbuild) |
| HTTP     | `node:http`                             | Express / Fastify     |
| UI       | static HTML + vanilla JS + one CSS file | React / Next / Vite   |
| DB       | Postgres via `postgres` (tagged templates) | an ORM / migrations tool |
| Browser  | Playwright (Chromium)                   | a full VM desktop     |
| LLM      | `@anthropic-ai/sdk`, computer-use tool  | an agent framework    |
| Dev env  | `docker compose` for Postgres + example app; the app itself runs on the host | everything in containers |

TypeScript rules: type-stripping only, so no `enum`, no `namespace`, no
constructor parameter properties. Import local files **with** the `.ts`
extension. `npm run check` type-checks.

## Layout

```
db/schema.sql          the whole schema; idempotent, applied on boot
src/db.ts              `sql` client + migrate()
src/server.ts          node:http server: JSON API + serves src/ui/
src/ui/                index.html, app.js, style.css (no build)
src/agent/             agent core + harness + computer-use + codebase tools
examples/<app>/        sample apps to point the agent at
compose.yaml           local stack (Postgres w/ named volume, example apps)
ee/                    proprietary (see ee/LICENSE); everything else is MIT
```

## Contracts between pieces

- **DB**: `db/schema.sql` — tables `settings`, `runs`, `steps`. Read it.
- **Server → harness**: server inserts a `runs` row (status `queued`), then
  calls `startRun(id)` from `src/agent/harness.ts` without awaiting it.
- **Harness → UI**: only through the DB. The UI polls the API, which reads
  `runs` + `steps`.
- **API key**: `settings` row with key `anthropic_api_key`; falls back to the
  `ANTHROPIC_API_KEY` env var.
- **Defaults**: `DATABASE_URL=postgres://guinea:guinea@localhost:5432/guinea_pig`,
  web UI on `http://localhost:3000` (`PORT`).

## Pull requests

The maintainer reviews every PR by reading it, so:

- Keep each PR readable by one person in under 15 minutes (aim for ≤ ~400
  changed lines excluding vendored files/lockfiles).
- The PR description is written **for the maintainer**: what it does, how it
  fits the mental model of the system, how to try it locally (exact
  commands), what was deliberately left out, and anything you're unsure of.
