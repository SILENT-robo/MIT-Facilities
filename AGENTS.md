# AGENTS.md: shared rulebook for Claude and Codex

Read this before touching the repo. Facts below were checked against the code on
2026-12-30 (after the projects, limits and facilities work). Anything marked UNVERIFIED was not confirmed.

## Project overview

MIT-Facilities is a booking portal for the MIT Workshop machine shop (and, newer,
the mechatronics labs) at Manipal Institute of Technology. Students send job
requests for a machine; their faculty guide approves; the workshop in-charge
schedules them with an operator; the operator runs the job. All four role pages
share one Supabase database and update live via Supabase Realtime. Long-term goal
(project brief): one place for every campus facility, its access rules, bookings,
approvals and resource allocation.

Live site: https://mit-facilities.vercel.app (Vercel project `mit-facilities`).

## Tech stack (installed versions, from node_modules)

- React 19.3.1 + react-dom 19.3.1, plain JavaScript (`.jsx`/`.js`), no TypeScript
- Vite 8.4.1 (Rolldown bundler) + @vitejs/plugin-react 6.3.1
- @supabase/supabase-js 2.120.0 (auth, Postgres via PostgREST/RPC, Realtime)
- three 0.187.0 (3D machine models on the landing page only)
- write-excel-file 4.1.9 (Excel export of groups and usage log)
- Google Identity Services + Drive REST, loaded at runtime in `src/lib/drive.js` (no npm dep)
- Node 22.19.0 / npm 11.7.0 on the owner's PC; CI workflow pins Node 22
- Backend: Supabase Postgres with RLS; all business logic in SQL functions in `supabase/migrations/`
- Database tests: Node's test runner over PGlite (Postgres in WebAssembly, dev dependency)
- No router library (hash routing), no state library, no CSS framework, no lint tooling

## Commands (Windows PowerShell, run from the repo root)

| Task | Command | Notes |
| --- | --- | --- |
| Install | `npm install` (CI uses `npm ci`) | |
| Env | `Copy-Item .env.example .env.local` then fill it | Needs `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`; optional `VITE_GOOGLE_CLIENT_ID`. No `.env.local` exists locally right now, so role pages show `ConfigMissing` |
| Dev server | `npm run dev` | Verified: serves http://localhost:5173/MIT-Facilities/ (default base) |
| Dev at root | `$env:BASE_PATH='/'; npm run dev` | README's `BASE_PATH=/ npm run dev` is bash-only |
| Build | `npm run build` | Verified: passes in ~1 s, output in `dist/`; warns LandingPage chunk is 613 kB |
| Preview build | `npm run preview` | |
| Deploy (prod) | `npx vercel --prod` | Manual, from this folder (linked via `.vercel/`). Git-based auto-deploy is not in use |
| Test | `npm test` | Rebuilds the database in memory from the migrations and checks the rules. Screens have no automated tests: click through them |
| Lint | none | No ESLint/Prettier config. Match the surrounding style by hand |
| Debate | `npm run debate -- "question" --rounds 3` | See `scripts/debate.mjs` and `discussion/PROTOCOL.md` |

Database changes: add a new file under `supabase/migrations/` and apply it to the
Supabase project (Supabase SQL editor or Supabase MCP `apply_migration`). There is
no `supabase/config.toml`, so the local Supabase CLI stack is not set up.
Whether every migration in the folder is applied to production: UNVERIFIED.

## Repo map

- `index.html`: Vite entry HTML, Google Fonts (Archivo, IBM Plex Mono), manifest
- `vite.config.js`: `base` = `BASE_PATH` env, else `/` on Vercel (`VERCEL=1`), else `/MIT-Facilities/` (GitHub Pages)
- `vercel.json`: framework vite, `npm run build`, output `dist`
- `.vercelignore`: keeps promo/, *.txt notes, backups out of CLI uploads
- `.github/workflows/deploy-pages.yml`: GitHub Pages build+deploy on push to main (alternative host; may not run, see Current state)
- `src/main.jsx`: React root, imports the four global stylesheets
- `src/App.jsx`: hash route -> page; role pages lazy-loaded; `#/` is the landing page
- `src/lib/supabase.js`: Supabase client; `isConfigured` false when env vars are missing
- `src/lib/api.js`: EVERY database call (tables + RPCs), each wrapped in `unwrap()` which throws readable Errors
- `src/lib/format.js`: request/machine status labels, IST (`Asia/Kolkata`) date formatting
- `src/lib/requestProfiles.js`: per-machine request-form labels/hints/accepted files (workshop, robot arm, cobot, mobile robot, trainers)
- `src/lib/drive.js`: Google Drive upload (`drive.file` scope) + pasted-link checks, 100 MB cap
- `src/lib/availability.js`, `excel.js`, `facultyDirectory.js`: slot maths, Excel export, faculty directory lookup
- `src/data/faculty.json`: scraped faculty directory (photos in `public/faculty/*.webp`)
- `src/hooks/`: `useSession` (auth + profile), `useLiveQuery` (fetch + Realtime refetch), `useHashRoute` (+ `go()`)
- `src/components/`: shared UI: `RoleGate`, `AuthPanel`, `Dialog`, `Notice`, `FileDrop`, `NotificationBell`, `UsageLog`, header/footer
- `src/pages/landing/`: campus landing page, three.js scenes (`scene/`), machine catalogue in `data.js`
- `src/pages/HomePage.jsx`: public machine-shop status board (`#/machine-shop`, also the fallback route)
- `src/pages/student/`: request form, faculty picker, my requests, schedule, groups
- `src/pages/faculty/`: approve/return/reject students' requests, class groups, directory
- `src/pages/incharge/`: review queue, scheduling calendar, machines, staff, usage
- `src/pages/operator/`: job queue, start/complete jobs, machine status
- `src/styles/`: `tokens.css` (palette, type scale), `base.css`, `layout.css`, `components.css`
- `supabase/migrations/`: timestamped SQL files, starting with the recovered first schema; the three `20261230*` files hold most of today's rules
- `supabase/tests/`: `db.mjs` (the in-memory database, `as(user)` and `rpc(user, ...)`) and the tests. Add one for every rule you change
- `research/mechatronics-labs-raw.json`: scraped lab equipment source data
- Local-only, git-excluded via `.git/info/exclude`: `promo/`, `_local-backup-pre-git/`, `GPTfinds.txt`, `Gemini finds.txt` (facility research notes), `.vercel/`

## Conventions (as used in the code)

- ES modules, 2-space indent, single quotes, semicolons, trailing commas in multi-line literals
- Components: one default-exported function component per `.jsx` file, PascalCase file names
- Libs/hooks: named exports, camelCase; hooks start with `use`
- Imports include the extension (`'./App.jsx'`, `'../lib/api.js'`)
- Short JSDoc `/** ... */` or `//` comments explaining *why*, written in plain sentences
- Pages never call `supabase` directly: add a function to `src/lib/api.js` and use it
- Status changes go through Postgres functions (`submit_request`, `faculty_review_request`,
  `review_request`, `operator_update_job`, `mark_no_show`, ...) that check the caller's role.
  RLS keeps rows private. Never move authorization into the client
- New SQL functions: `security definer set search_path = ''`, check the caller first, then `lock_schedule(true)` if it changes staff, machines or bookings (`false` if it only sends or approves), lock profile and project rows with `for no key update`, and grant execute by name (new functions are private by default)
- Limits come from `booking_rules`; screens read them through `useBookingRules`
- Live data: `useLiveQuery(fetcher, ['table', ...], deps)` refetches on any change in those tables
- Role-gated pages wrap content in `<RoleGate roles={[...]}>{(profile) => ...}</RoleGate>`
- Routing is hash-based (`#/student`, `#/faculty`, `#/incharge`, `#/operator`, `#/machine-shop`) so
  static hosts need no rewrites. Navigate with `go('student')`
- CSS: plain CSS, one stylesheet per page folder, lowercase-hyphen class names (`btn btn-quiet btn-sm`,
  `notice-error`); colors and sizes come from variables in `tokens.css` (Manipal orange `--orange`)
- Times are shown in IST using helpers in `format.js`; store timestamps as timestamptz
- Migrations: `supabase/migrations/YYYYMMDDHHMMSS_snake_case.sql`, append-only; to change a function,
  `create or replace` it in a new migration (latest file wins). Hide data with `active = false`, don't delete
- UI copy: plain, friendly sentences, no jargon (users are students and workshop staff)
- Commits: imperative sentence-case summary ("Tailor the request form to each machine ..."); work lands
  on `claude/...` branches and merges to `main` through PRs
- Secrets: only the Supabase *publishable* key and Google OAuth *client ID* go in the browser.
  Never commit `.env*` (except `.env.example`), `node_modules/`, `dist/`, `.vercel/`

## Current state (2026-12-30)

- Projects with invited teammates, shared limits, no-show pauses, offers of freed slots, several facilities with their own in-charges and hours, rooms without operators, two-step sign-in for staff, password reset, activity log
- Head in-charge is the flag `profiles.is_head_incharge`; a facility in-charge has rows in `facility_incharges`
- 3D printing and Seminar halls exist but are closed until someone adds their machines or rooms
- Deploys are manual (`npx vercel --prod`); apply migrations first
- The GitHub Pages workflow exists as an alternative host; whether it runs is UNVERIFIED
- No linter and no automated screen tests
- `requests.faculty_guide` (free text) is the saved guide name; prefer `guide.full_name` when present

## Two-agent collaboration
- Two AI agents work in this repo: Claude (Claude Code) and Codex (OpenAI). The human owner makes the final decisions.
- Only ONE agent edits code at a time. By default Claude implements and Codex reviews, unless the human says otherwise.
- Discussion happens in /discussion as markdown files, never only in chat, so the other agent can read it.
- During a debate both agents are read-only: no file edits except appending to the discussion file.
- Disagree openly and specifically. Agreeing just to be agreeable is useless. Cite file paths and line numbers.
- Decisions are recorded in /discussion/DECISIONS.md with the date, the decision, the reasoning, and who approved it (always the human).

### How debates run

- `node scripts/debate.mjs "<question>" [--rounds 3] [--file discussion/<slug>.md]` (or `npm run debate -- ...`)
- Codex speaks first, then Claude, each round; Claude writes a final `## Synthesis`. Format: `discussion/PROTOCOL.md`
- The script calls both CLIs read-only (`codex exec --sandbox read-only`; `claude -p --tools Read,Grep,Glob`)
  and appends each turn itself; agents output only their turn text
- After a debate the human reads the synthesis and records the outcome in `discussion/DECISIONS.md`
