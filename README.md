# MIT Facilities: machine shop

A booking portal for the MIT Workshop machine shop at Manipal Institute of
Technology. Three pages share one Supabase database, so a request moves from
student to in-charge to operator and every page updates live.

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

1. Student sends a request and names their faculty guide → `faculty_review`
1. Faculty guide approves → `pending_approval`, or sends it back → `changes_requested`, or rejects → `rejected`
2. In-charge approves with a time slot and operator → `scheduled` (a row in `bookings` blocks that slot on the machine), or asks for changes → `changes_requested`, or rejects → `rejected`
3. Operator starts the job → `in_progress` (machine shows "In use")
4. Operator completes it → `completed`
5. If the student does not turn up for a slot that has started, the in-charge or operator marks it → `no_show`. Students with 2 or more no-shows have their new requests placed after everyone else's in the in-charge's review queue.

Every step sends an in-app notification (the bell in the header) to the
people involved: student, faculty guide, in-charge and operator. Publishing
class groups tells each student their group.

All status changes go through Postgres functions (`submit_request`,
`review_request`, `operator_update_job`, ...) in
`supabase/migrations/`, which check who is allowed to do what. Row level
security keeps each student's requests private.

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
supabase/migrations/      schema, functions, policies and machine seed data
.github/workflows/        GitHub Pages deployment
```

## Run locally

```bash
cp .env.example .env.local   # then fill in your Supabase URL and publishable key
npm install
BASE_PATH=/ npm run dev
```

## Deploy to Vercel

1. On [vercel.com/new](https://vercel.com/new), import `SILENT-robo/MIT-Facilities`.
   Vercel detects Vite; `vercel.json` sets the build. Leave the root directory as is.
2. Under **Environment Variables**, add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_PUBLISHABLE_KEY` (publishable key only).
3. Click **Deploy**. Every push to `main` redeploys.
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
