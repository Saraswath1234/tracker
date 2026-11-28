# DefectTrack

Defect management for software testing teams: React + Tailwind frontend, FastAPI backend, PostgreSQL database.

All five phases are built and tested: dashboard, projects, defect management, create/edit/details, developer and
tester workflow, pending retest, comments, screenshots (with Ctrl+V paste), activity history, notifications,
email, scheduled reminders, reports, Excel export and import, settings, and role permissions.

---

## Updating an existing installation (keeps your data)

1. Stop the backend and frontend (Ctrl + C in both windows).
2. Extract this zip **over your existing `defecttrack` folder** and choose **Replace** when Windows asks.
   Your `.venv`, `node_modules`, `backend\.env` and uploaded screenshots are not in the zip, so they are kept.
3. In the backend window (with `(.venv)` showing), apply the upgrade once:
   ```powershell
   python -m app.database.init_db
   ```
   It prints each upgrade it applies and ends with `Database ready.` Running it again changes nothing.
4. Start the backend on your port, for example `uvicorn app.main:app --reload --port 26134`.
5. Check `frontend\.env.local` says the same port (`API_URL=http://127.0.0.1:26134`), then run `npm run dev`.

No new Python or npm packages are needed for this update.

## Run it on your computer

You need three things installed:

| Tool | Version | Check with |
|---|---|---|
| Python | 3.11 or newer | `python --version` |
| Node.js | 18 or newer | `node --version` |
| PostgreSQL | 14 or newer (or Docker) | `psql --version` |

### Step 1 — Start PostgreSQL and create the database

**Option A: Docker (easiest).** From the `defecttrack` folder:

```bash
docker compose up -d
```

That's it. Skip to Step 2.

**Option B: PostgreSQL installed on your machine.** Open `psql` (on Windows, "SQL Shell (psql)" from the Start menu)
and run:

```sql
CREATE USER defecttrack WITH PASSWORD 'defecttrack';
CREATE DATABASE defecttrack OWNER defecttrack;
```

### Step 2 — Start the backend (terminal 1)

```bash
cd backend
python -m venv .venv
```

Activate the virtual environment:

- Windows (PowerShell): `.venv\Scripts\Activate.ps1`
- Windows (Command Prompt): `.venv\Scripts\activate.bat`
- macOS / Linux: `source .venv/bin/activate`

Then:

```bash
pip install -r requirements.txt
```

Copy the settings file:

- Windows: `copy .env.example .env`
- macOS / Linux: `cp .env.example .env`

Create the tables and sample data, then start the server:

```bash
python -m app.database.init_db --demo
uvicorn app.main:app --reload --port 8000
```

Check it works: open http://localhost:8000/api/health — you should see `"status":"ok"`.
API documentation is at http://localhost:8000/docs.

### Step 3 — Start the frontend (terminal 2)

```bash
cd frontend
npm install
npm run dev
```

If the backend runs on a port other than 8000, put that port in `frontend/.env.local`:

```
API_URL=http://127.0.0.1:26134
```

Open **http://localhost:5173** and sign in.

### Sign-in accounts

| Role | Email | Password |
|---|---|---|
| Admin | admin@defecttrack.local | Admin@123 |
| Test Lead | lead@defecttrack.local | ChangeMe123! |
| Testers | `@iitmpravartak.net` tester accounts (Varsha Eswaran, Sivasrigananapathi Sundaram, Sakthibalaji M, Akilesh Thankathurai, Barrehannahhavilah Mani, Sree Gousalya V, Saraswathi Karunanidhi) | Tester@123 |
| Developer (per project) | `developer@<project_code>` (e.g. `developer@cag`, `developer@grm`) | Developer@123 |

Change these passwords after first sign-in (user menu → Change password, or Team Members → Reset password). Each project automatically gets its own `developer@<project_code>` account (usable concurrently by that project's developers), so developers only see their own project's defects.
With `--demo`, two projects exist, CAG and GRM, with no defects yet.

### A 5-minute walkthrough

1. Sign in as **Varsha (tester)**. Go to **Projects → Open project → Add New Defect**. Type the module, type
   "Karthik Iyer" as developer, and paste a screenshot with Ctrl+V.
2. In a private/incognito window, sign in with the shared **Developer** credential (`developer@defecttrack.local`). Open the bell notification or Defect Management and move the defect
   to Accepted, In Progress, then Ready for Retest with a comment.
3. Back as Varsha, open **Pending Retest** and Fail it, or Pass it to close it.
4. Sign in as the **Admin** to delete a defect, see it in Activity History, and restore it from
   Settings → Deleted records.

### Troubleshooting

| Problem | Fix |
|---|---|
| `connection refused` / `password authentication failed` when running `init_db` | PostgreSQL isn't running, or the user/database from Step 1 wasn't created. Check `DATABASE_URL` in `backend/.env`. |
| Port 5432 already in use (Docker) | You already have PostgreSQL installed. Use Option B instead, or change the port in `docker-compose.yml` and `DATABASE_URL`. |
| PowerShell says scripts are disabled when activating | Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, or use Command Prompt. |
| Login page says it can't reach the server | The backend (terminal 1) isn't running on port 8000. |
| `pip install` fails building `psycopg` | Upgrade pip: `python -m pip install --upgrade pip`, then retry. |
| Start completely fresh | Drop and recreate the database (Step 1), delete `backend/uploads/*`, rerun `init_db`. |

### Production setup

- Run `python -m app.database.init_db` **without** `--demo`. Set `ADMIN_EMAIL`, `ADMIN_NAME` and `ADMIN_PASSWORD`
  environment variables first to choose the first Test Lead account.
- Set a long random `JWT_SECRET` in `.env`.
- To send email notifications, fill in the `SMTP_*` values in `.env`, restart the backend, then tick
  "Also send these notifications by email" under Settings → Notifications and reminders.
- Build the frontend with `npm run build` and serve `frontend/dist` behind a web server that forwards `/api` to the
  backend.

### Run the automated tests

With a **fresh** demo database and the backend running:

```bash
cd backend
pip install httpx
python tests/smoke_test.py
```

It runs 66 checks covering every role, the full workflow, concurrent ID generation, permissions, uploads, reports,
Excel import/export, settings and reminders.

---

## How it works

### Workflow

`Open → (Accepted) → In Progress → Ready for Retest → Closed`, and on a failed retest
`Ready for Retest → Reopened → In Progress`. Accepted is optional: a developer can acknowledge a defect first, or
start work straight from Open.
The server rejects any other change. Allowed changes, who may make them, and which need a comment are rows in the
`workflow_transitions` table, editable under Settings → Workflow rules.

| Role | Can do |
|---|---|
| Admin | Everything a test lead can do, plus delete and restore defects, projects and comments |
| Test Lead | All projects, set tester and developer, edit any defect, projects, team, reports, settings (no deleting) |
| Tester | Log defects in their projects, edit defects they logged or are assigned to, comment, retest (pass/fail) |
| Developer | See defects in their projects, comment, move them to In Progress and Ready for Retest |

Permissions are lists stored per role (Settings → Roles and permissions); the server checks them on every request.

### Typed names: module, tester and developer

Module, Tester Name and Developer are typed. The six testers are offered as suggestions, and the project's module list
as module suggestions. When a typed tester name matches a person's account (ignoring capitals), the defect is linked to that
account. All developers share the single `developer@defecttrack.local` credential (usable concurrently by multiple developers),
and can view, filter by typed developer name, comment on, and transition defects in their projects.

### Deleting

Only the Admin role can delete (the server checks this on every request). Deletes are soft: the record is hidden but
kept, who deleted it and when is recorded in Activity History, and an admin can restore it from
Settings → Deleted records. Deleting a project hides its defects with it; restoring brings them back.

### Design decisions

- **Business rules live in the database**: priority colours and SLA days, statuses, workflow rules, notification
  events, reminder frequency, defect ID format, environments and screenshot limits.
- **Concurrency-safe IDs**: each project's counter is incremented with a single `UPDATE … RETURNING`, which locks the
  row until the transaction commits. Tested with 15 simultaneous creates.
- **Server timestamps**: created/updated/fixed/closed times are set by the server, never the browser.
- **Permanent audit trail**: `defect_history` rows are only ever inserted. Deleting a defect is a soft delete.
- **Dashboard** shows only summary cards, priority overview and analytics; it refreshes every 60 seconds and when
  you return to the tab.
- **Reminders**: APScheduler checks every 15 minutes and sends SLA and pending-retest reminders at most once per
  configured period per defect.
- **Excel import** is all-or-nothing: if any row has a problem, nothing is imported and each bad row is listed.
- **AI** is off (`AI_ENABLED=false`); nothing depends on an AI key.

### Project structure

```
backend/app/
  routers/      HTTP endpoints only
  services/     business logic (defects, workflow, analytics, Excel, notifications, email)
  models/       SQLAlchemy tables
  schemas/      Pydantic request/response models
  database/     session and init_db (schema + seed)
  middleware/   authentication and permission checks
  utilities/    security (JWT, bcrypt) and permission keys
  scheduler/    reminder jobs
frontend/src/
  pages/        one file per screen
  components/   layout, UI primitives, defect widgets
  context/      auth, app data (lookups, selected project), toasts
  services/     API calls
  hooks/        data loading, notifications
```

### Database tables

users, roles, projects, project_modules, project_members, defects, priorities, statuses, workflow_transitions,
defect_comments, defect_attachments, defect_history, retest_records, notifications, application_settings.

Tables are created by `init_db` (safe to rerun). For long-term production use, consider adding Alembic migrations
before changing the schema.
