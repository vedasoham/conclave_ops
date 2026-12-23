# Pre-Vibrant: Bioventure Connect · organiser dashboard

A simple web app for the conclave team:

- **Dashboard**: a summary of participants (registrations, pending, approved and declined, daily responses, answers to the form's choice questions) with buttons into every page.
- **Approvals**: authorities read each registration and approve or decline it, alone or several at once. They can filter by the form's multiple-choice and checkbox questions, and there is no scoring.
- **Sheets**: Excel-like tabs (Registrations, Committees, Committee members, plus any tab you add). Every edit saves on its own and shows on every page.
- **Committees**: cards built from the Committees and Committee members tabs.
- **Settings** (super admin only): the Google Form link, the Google project sheet, and team accounts.

Login is local: a username and password, with no Google sign-in. The **super admin** (you) manages settings and accounts. **Admins** (the conclave authorities) review registrations and edit sheets.

## How the pieces fit

```
Google Form ──► Apps Script bridge ──► Cloudflare Worker + D1 database ──► the screens
                       ▲                         │
                       └── project Google Sheet ◄┘  (a copy of every tab, refreshed within 5 minutes)
```

- Every 5 minutes, and whenever someone taps **Sync now**, the Worker asks the bridge for the form's responses. New responses are added to the Registrations tab as Pending.
- Edits made in the app are never overwritten by a sync.
- When a form question is added, it becomes a new column. Choice questions become Approvals filters.

## Going live (Cloudflare stays exactly as it is)

The Worker `conclave-ops` is unchanged, along with its D1 database `conclave-ops`, the secrets `PASSWORD_PEPPER`, `BRIDGE_URL` and `BRIDGE_SECRET`, and the Workers Builds settings.

1. **Push to GitHub.** Workers Builds runs `npm run build`, then applies the migration `0100_previbrant_init.sql`, then deploys. The new tables are named `pv_…`, so the old app's tables are left untouched.
2. **Update the Google bridge** in the existing Apps Script project:
   1. Delete all the old `.gs` files.
   2. Add one file `Code.gs` with the contents of `bridge/Code.gs`.
   3. In Project Settings, tick "Show appsscript.json". Then replace that file with `bridge/appsscript.json`.
   4. Keep the Script Property `BRIDGE_SECRET`; nothing else is needed.
   5. Pick `checkSetup` and press ▶ Run once, then allow access.
   6. Go to Deploy → Manage deployments → ✏️ → Version: **New version** → Deploy. The URL stays the same, so `BRIDGE_URL` doesn't change.
3. **Create the super admin.** Open the site. The first visit shows "Create the super admin". The setup key is the `PASSWORD_PEPPER` value in `.env.local`.
4. **Settings → Registration form.** Paste the form's **edit** link (`…/forms/d/…/edit`) and press Save and fetch. The Google account that runs the bridge must be able to edit the form.
5. **Settings → Project Google Sheet.** Press **Create it for me**, or paste the link of a sheet you made.
6. **Settings → Team accounts.** Add an admin for each authority. Each one sets their own password at first sign-in.

## Local development

```
npm install
npm run dev        # http://localhost:8787, with a sample form (made-up answers)
node scripts/smoke.mjs   # API check against a fresh local database
node scripts/shots.mjs screenshots   # screenshots of every page
```

`.dev.vars` needs `PASSWORD_PEPPER` and `BRIDGE_SECRET`. Local runs use `BRIDGE_URL=mock`.
