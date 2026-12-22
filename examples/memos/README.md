# Memos example app

[Memos](https://github.com/usememos/memos), a self-hosted notes app, as a target for Guinea Pig.

## Start / stop

```sh
docker compose -f examples/memos/compose.yaml up -d     # http://localhost:5230
docker compose -f examples/memos/compose.yaml down      # stop, keep data
docker compose -f examples/memos/compose.yaml down -v   # stop, wipe data
```

## Codebase link

<https://github.com/usememos/memos/tree/26.11.3> (same release as the image)

## First-run setup

A fresh instance opens on "Set up your instance". The first account is the admin. Create it once, then skip the welcome tour:

- Username: `qa-admin`
- Password: `guinea-pig-test-2026`

These are throwaway local test credentials. Include them in the feature description so the agent can sign in.

## Feature descriptions to paste

Sign in as `qa-admin` / `guinea-pig-test-2026`, then:

1. **Tags:** Save a memo `orchid-731 #guinea-pig` and another `cedar-284`. Click the `guinea-pig` tag in the sidebar. Only the first memo should be listed.
2. **Search:** Save memos `orchid-731` and `cedar-284`. Search for `orchid-731`: only matching memos should show. Then search for `nope-000`: it should say "No matching memos" and offer "Clear filters".
3. **Checklists:** Save a memo with three checklist items (start the first line with `- [ ] `). Tick one in the timeline and reload. Only that item should stay ticked.
4. **Special characters:** Save a memo containing `"quotes" <angle brackets> <script>alert(1)</script> & &amp; 🐹 #special_tag`. All of it should appear as literal text, no alert should fire, and `special_tag` should be listed in the sidebar.
5. **Long input:** Try to save a memo longer than 8 KB (for example 9,000 characters). It should be rejected with a "larger than your limit of 8.0 KB" error, and the text should stay in the editor, even after a reload.
6. **Nickname:** In Settings → My Account → Edit, set Nickname to `Ada <QA> 🐹` and save. The account button at the bottom of the sidebar should show it exactly.

Memos persist between runs, so wipe the data (`down -v`) if leftovers would confuse a check.
