# MIT Facilities

A booking portal for the MIT Workshop machine shop, labs and other facilities at
Manipal Institute of Technology. Four pages share one Supabase database, so a
request moves from student to faculty guide to in-charge to operator and every
page updates live.

| Page | Path | Who | What they do |
| --- | --- | --- | --- |
| Faculty guide | `#/faculty` | `faculty` role | Approve, send back or reject requests from their students before they reach the in-charge; split a class into random project groups, edit them, publish (locks them) and download them as Excel; view and export their students' machine usage |
| Student | `#/student` | Any student (self sign-up) | Pick a machine, send a job request, track it, cancel or resubmit |
| Workshop in-charge | `#/incharge` | `incharge` role | Review requests, approve and schedule them with an operator, ask for changes or reject, mark no-shows, manage machines and operators, view and export the usage log |
| Machine operator | `#/operator` | `operator` role | See assigned jobs, start and complete them, report machine status |

The landing page (`#/`) shows every fabrication machine on campus, grouped by
service (3D printing, laser cutting, CNC, water jet and EDM, and more), with
3D models of the machines. Its data lives in `src/pages/landing/data.js`.
The machine shop status board is at `#/machine-shop`.

## How a request flows

1. A student starts a project, names a faculty guide and invites teammates. The guide confirms it, or confirms it by approving its first request.
2. A team member sends a request → `faculty_review`
3. The guide approves → `pending_approval`, sends it back → `changes_requested`, or rejects → `rejected`
4. The in-charge gives it a slot and an operator → `scheduled` (a row in `bookings` blocks the machine and the operator), or sends it back or rejects it. Rooms need no operator.
5. The operator starts the job → `in_progress`, then completes it → `completed`, or stops it, which returns it to the in-charge for a new slot
6. If nobody turns up within 15 minutes, the operator or in-charge marks it → `no_show`

Every step sends an in-app notification to the people involved.

## Limits

They live in the `booking_rules` table. The head in-charge changes them on the
Rules tab. The defaults:

- One open request per machine and two machines at once for a team, 8 booked hours a week, three open requests per student
- Requests up to 30 days ahead; cancelling within 24 hours of a slot is recorded
- Two no-shows in 30 days pause new requests for 14 days
- A freed slot is offered to the next student with a later booking on that machine
- Only `learner.manipal.edu` and `manipal.edu` addresses can sign up. Change this in SQL (`allowed_email_domains`, `allowed_emails`).

## Who can do what

All changes go through Postgres functions in `supabase/migrations/` that check
the caller. Row level security keeps each person's data private, and the browser
cannot write to tables directly, apart from a person's own details.

- **Head in-charge:** every facility, staff, limits and the activity log. To make the first one, run this once in the SQL editor:
  `update public.profiles set role = 'incharge', is_head_incharge = true where email = '...';`
- **Facility in-charge:** only the facilities they are listed on
- **Faculty:** professors in the directory open an emailed link and choose a new password to get faculty access. The head in-charge can add others, and a removal lasts until they are added back.
- **Two-step sign-in:** staff can turn it on. From then on the database refuses their staff rights without the code. `require_staff_mfa` in `booking_rules` makes it compulsory.

## Project layout

```
src/
  App.jsx                 hash routing between the pages
  lib/supabase.js         Supabase client (reads VITE_ env vars)
  lib/api.js              every database call, shared by all pages
  lib/format.js           status labels and IST date formatting
  hooks/                  session, realtime queries, hash routing
  components/             header, footer, machine nameplate, dialogs, sign-in
  pages/landing/          campus landing page, 3D machine scenes (three.js) and machine data
  pages/HomePage.jsx      machine shop status board (#/machine-shop)
  pages/student/          student page
  pages/incharge/         workshop in-charge page
  pages/operator/         machine operator page
  styles/                 design tokens, base, layout and shared components
  pages/faculty/          faculty guide page
supabase/migrations/      schema, functions, policies and seed data
supabase/tests/           database tests (npm test)
.github/workflows/        GitHub Pages deployment
```

## Run locally

```bash
cp .env.example .env.local   # then fill in your Supabase URL and publishable key
npm install
BASE_PATH=/ npm run dev
```

`npm test` rebuilds the whole database in memory from the migrations and checks
the rules. It needs no Supabase project and touches nothing live.

## Deploy to Vercel

1. On [vercel.com/new](https://vercel.com/new), import `SILENT-robo/MIT-Facilities`.
   Vercel detects Vite; `vercel.json` sets the build. Leave the root directory as is.
2. Under **Environment Variables**, add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_PUBLISHABLE_KEY` (publishable key only).
3. Click **Deploy**. To publish by hand from a linked folder, run `npx vercel --prod`.
   Apply new migrations first, because the pages and the database rules change together.
4. In Supabase, under **Authentication > URL Configuration**, set the Site URL
   to the Vercel URL so sign-up confirmation links come back to the site.

## Deploy to GitHub Pages (alternative)

1. **Settings > Pages > Build and deployment > Source:** choose **GitHub Actions**.
2. **Settings > Secrets and variables > Actions > Variables:** add
   `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`
   (Supabase > Project settings > API). Only the publishable key goes here,
   never the `service_role` key.
3. Push to `main`. The site deploys to
   `https://<user>.github.io/MIT-Facilities/`.

In Supabase, add that URL under **Authentication > URL Configuration** so
sign-up confirmation links come back to the site.

## Google Drive uploads (drawing / CAD files)

The request form has a file box. A student drops a file, signs in with Google
in a popup, and the file is saved in **their own** Google Drive (folder
"MIT Facilities uploads"), shared as "anyone with the link can view". Only the
link and file name are stored on the request, and faculty, the in-charge and
the operator see it on the job. Nothing is uploaded to Supabase.

The site asks only for the `drive.file` scope, so it can see the files it
created and nothing else in the student's Drive. Google lists this scope as
non-sensitive, so no app review is needed.

Without `VITE_GOOGLE_CLIENT_ID` the box falls back to "paste a Drive link".
To turn on drag and drop:

1. Go to <https://console.cloud.google.com/>, create a project (e.g. "MIT Facilities").
2. **APIs & Services > Library**: enable **Google Drive API**.
3. **Google Auth Platform > Branding** (OAuth consent screen): app name, support
   email, audience **External**. Under **Data access** add the scope
   `.../auth/drive.file`. Under **Audience** press **Publish app** so any
   student can sign in (in Testing mode only listed test users can).
4. **Clients > Create client**: type **Web application**. Under
   **Authorized JavaScript origins** add every address the site runs on, e.g.
   `https://your-app.vercel.app`, `https://silent-robo.github.io` and
   `http://localhost:5173`. No redirect URI is needed.
5. Copy the **Client ID** (ends in `.apps.googleusercontent.com`). Do not copy
   or download the client secret; the site does not use it.
6. Put it in `VITE_GOOGLE_CLIENT_ID`: in `.env.local` for local runs, in Vercel
   > Project > Settings > Environment Variables for the live site (then
   redeploy), and as a repository variable for the GitHub Pages workflow.

If a student's college Google account blocks public sharing, the upload still
works and the form tells them to share the file themselves or paste a link.

## Staff accounts

Everyone signs up on the student page. To make someone the workshop
in-charge, run once in the Supabase SQL editor:

```sql
update public.profiles set role = 'incharge' where email = 'person@manipal.edu';
```

The in-charge can then turn any signed-up account into a machine operator
from the Operators tab and assign them to machines.

## Machines

The 19 machines seeded come from the
[MIT Workshop lab page](https://www.manipal.edu/mit/department-faculty/department-list/mechanical-engineering/labs/mw.html).
Quantities are not published, so one of each is added; the in-charge can
add more units from the Machines tab.
