-- Applied on every server start (see src/db.ts). Must stay idempotent.

-- Key/value settings, e.g. key = 'anthropic_api_key'.
-- NOTE: stored in plain text for now (local dev only).
create table if not exists settings (
  key   text primary key,
  value text not null
);

-- One row per agent run ("go test this feature").
create table if not exists runs (
  id          bigserial primary key,
  created_at  timestamptz not null default now(),
  target_url  text not null,          -- where the app under test is running
  repo_url    text,                   -- git URL or local path the agent may read
  task        text not null,          -- the feature description / instructions
  status      text not null default 'queued',  -- queued | running | done | error
  summary     text,                   -- agent's final report (markdown)
  findings    jsonb,                  -- [{ severity, title, details }]
  error       text,                   -- set when status = 'error'
  finished_at timestamptz
);

-- The recorded session: everything the agent saw and did, in order.
create table if not exists steps (
  id          bigserial primary key,
  run_id      bigint not null references runs(id) on delete cascade,
  idx         int not null,           -- 0,1,2... order within the run
  created_at  timestamptz not null default now(),
  kind        text not null,          -- thought | action | tool | console | network
  action      jsonb,                  -- tool input, e.g. {"action":"left_click","coordinate":[x,y]}
  text        text,                   -- model text, tool output, console message...
  screenshot  bytea                   -- PNG/JPEG taken after the action, if any
);
create index if not exists steps_run_id_idx on steps (run_id, idx);
