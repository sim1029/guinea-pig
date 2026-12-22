# Guinea Pig 🐹

QA for agents. Describe a feature; an AI agent drives your running app via
computer use, records what it did, and reports what broke.

Status: early prototype. See [AGENTS.md](AGENTS.md) for how the code is laid out.

## Local development

Copy `.env.example` to `.env`, then start the local Postgres service and app:

```sh
cp .env.example .env
npm install
npm run stack:up        # Postgres + apply Prisma migrations
npm run dev
```

The app runs on the host at `http://localhost:3000`; Docker Compose runs only
Postgres. The database data persists across `npm run stack:down` and
`npm run stack:up`. Use `npm run stack:psql` to open `psql`, or
`npm run stack:reset` to remove the database volume and start fresh.

## License

Open core: MIT, except the `ee/` directory, which is under a commercial
license (see [LICENSE](LICENSE) and [ee/LICENSE](ee/LICENSE)).
