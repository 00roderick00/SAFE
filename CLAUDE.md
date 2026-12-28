# SAFE — Project Context

SAFE is Roderick Jones's multiplayer heist game. Players guard token vaults with three lock games, expose the vault for a 10-minute raid window, and crack other players' (or practice bots') locks to steal tokens.

**This repository is the production app.** Remote: `github.com/00roderick00/SAFE`. Production branch: `main`. Live site: https://safe-orpin-xi.vercel.app (Vercel). GitHub Pages still serves an old January 2026 client-only build and is not the current game.

## Stack

- React 19, Vite 7, TypeScript, Tailwind 4, Zustand 5, React Router 7
- Supabase Auth (magic link), Postgres with row-level security, and Edge Functions
- Server-issued attack sessions and server-settled balances
- Vitest + Testing Library + happy-dom; Deno-style tests live next to the Edge Functions

The browser talks to Supabase with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Service-role keys and the Anthropic key stay in Supabase Edge Function secrets, never in the client bundle.

## Commands

- `npm install` — setup
- `npm run dev` — Vite dev server
- `npm test` — Vitest suite
- `npm run build` — `tsc -b && vite build`
- `npm run lint` — ESLint
- `npm run verify-repo` — confirm this tree is the rebuilt app

## Architecture

- `src/screens/` — routed screens; `App.tsx` gates onboarding and sign-in
- `src/store/` — Zustand presentation caches. Signed-in balances, loadouts, and attack outcomes come from the server and overwrite local state on hydrate
- `src/game/` — economy formulas, catalog, history/leaderboard mappers
- `src/services/` — Supabase client, Edge Function API, session hydrate, defence polling
- `src/components/minigames/` — lock engines, lazy-loaded through the registry
- `supabase/migrations/` — schema and RLS
- `supabase/functions/` — `list_targets`, `search_targets`, `start_attack`, `submit_result`, `set_exposure`, `resolve_defense`, `generate_game`

When Supabase is unavailable, leftover client-only bot practice can still run, and the UI labels that path as local.

## Security model (current)

- Token movement goes through Edge Functions and `settle_attack` / `insert_ledger`
- Answer locks (`keypad`, `colorcode`, `combination`) and `chesspuzzle` are recomputed on the server
- DSL custom games are verified by replaying the input trace
- Other arcade/puzzle locks are only plausibility-checked (time/score). A vault with **zero** server-verifiable locks cannot be breached
- Exposure is stored as `safes.exposed_until` and enforced in `start_attack` / `list_targets`

Read `PROGRESS-SECURITY.md`, `PROGRESS-DEFENCE.md`, and `REVIEW.md` before changing settlement, RLS, or exposure.

## Conventions

- Minigame contract: `{ difficulty, seed, config?, onComplete(result) }` via the registry
- Economy math lives in the shared economy modules; do not reimplement loot/fee math in screens
- Tunables live in `src/game/constants.ts` and `supabase/functions/_shared/constants.ts` (keep them aligned)
- Custom-game AI output is data, never executable code
- Do not put secrets in committed files
