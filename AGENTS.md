# Guinea Pig — notes for humans and coding agents

Guinea Pig is QA for agents: you describe a feature, an AI agent drives your
running app through screenshots (computer use), and you get back a recorded
session plus a findings report.

## Principles

- **Minimal.** Few dependencies, small well-known libraries over frameworks.
  Readability beats cleverness.
- **Build only what is asked.** No speculative features, abstractions, or
  config knobs.
- **One way to do things.** Reuse `src/db.ts` (Prisma); don't add a second DB
  client, router, state library, or bundler.

## Stack (and why)

| Concern  | Choice                                  | Instead of            |
|----------|-----------------------------------------|-----------------------|
| Runtime  | Node ≥22.9 running `.ts` directly (`--experimental-strip-types`) | a server build step |
| HTTP     | Koa + `@koa/router` (JSON API)          | Express / Fastify / Next |
| UI       | plain React (no meta-framework), built by Vite | Next / Remix   |
| DB       | Postgres + Prisma 7 (`prisma-client` generator, `@prisma/adapter-pg`) | raw SQL |
| Browser  | Playwright (Chromium)                   | a full VM desktop     |
| LLM      | OpenAI Responses API, `computer` tool, model `gpt-6.1-terra`; loop hand-written | an agent framework |
| Dev env  | `docker compose` for Postgres; the app runs on the host | everything in containers |

Server TypeScript rules (type-stripping): no `enum`, no `namespace`, no
constructor parameter properties. Import local files **with** the `.ts`
extension. Prisma enums are fine (generated as plain objects). `npm run check`
type-checks.

## Layout

```
prisma/schema.prisma   the whole data model
prisma/migrations/     generated SQL migrations (commit them)
src/db.ts              exports `prisma`
src/generated/prisma/  generated client (gitignored; `npm install` regenerates)
src/server.ts          Koa: JSON API under /api, serves the built UI
web/                   React app (Vite); dev server proxies /api to Koa
src/agent/             agent core + harness + computer-use + codebase tools
examples/<app>/        sample apps to point the agent at (own compose file)
compose.yaml           local stack (Postgres w/ named volume)
ee/                    proprietary (see ee/LICENSE); everything else is MIT
```

## Contracts between pieces

- **DB**: `prisma/schema.prisma`: models `Setting`, `Run`, `Step`. Read it.
  Schema change = edit it + `npm run db:migrate:dev -- --name <what>`.
- **Server → harness**: server creates a `Run` (status `queued`), then calls
  `startRun(id)` from `src/agent/harness.ts` without awaiting it.
- **Harness → UI**: only through the DB. The UI polls the API, which reads
  runs + steps.
- **API key**: `Setting` with key `openai_api_key`; falls back to the
  `OPENAI_API_KEY` env var.
- **Defaults**: `DATABASE_URL=postgres://guinea:guinea@localhost:5432/guinea_pig`,
  API/UI on `http://localhost:3000` (`PORT`).

## Pull requests

The maintainer reviews every PR by reading it, so:

- Keep each PR readable by one person in under 15 minutes (aim for ≤ ~400
  changed lines excluding vendored files/lockfiles).
- The PR description is written **for the maintainer**: what it does, how it
  fits the mental model of the system, how to try it locally (exact
  commands), what was deliberately left out, and anything you're unsure of.
