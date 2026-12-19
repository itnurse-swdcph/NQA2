# NQA · Nursing Quality Assurance

Monthly indicator entry and reporting for the Nursing Mission of Somdet Phra Yuppharat Sawang Daen Din Hospital.

## Architecture

- **Frontend:** static `index.html` and `config.js`, deployed from this repository with GitHub Pages.
- **Backend:** Supabase Edge Function `nqa-api`; the function authenticates the shared department PIN, issues short-lived app sessions, checks department scope, and performs all database operations.
- **Database:** Supabase Postgres in project `fjmgspmxsgdlyxubefju`. Public browser code contains only the Supabase publishable key; it does not read database tables directly.
- **Access control:** every public-schema table has RLS enabled, with `anon` and `authenticated` table privileges revoked. The Edge Function uses its server-side service role after checking the PIN and session.
- **Catalog:** imported from the existing NQA Google Sheet: 25 departments (24 service departments and the nursing group), 108 indicators, 1,213 applicability mappings, and 108 aggregation rules. The original workbook remains in Google Drive as the source/backup. The source had no monthly values or audit rows at migration time.

The browser collects monthly numerator and denominator values, shows each definition, and calculates the result. FY2570 is Oct 2026–Sep 2027. The nursing group can view unit reports and an IPD-only rollup across the 12 IPD units, and export `.xlsx` reports.

## Supabase setup

1. Apply `supabase/migrations/20261219010458_init_nqa_schema.sql` to the Supabase project. It creates the normalized schema, indexes, RLS, and restricted table privileges.
2. Import the existing catalog rows into `departments`, `indicators`, `indicator_departments`, and `aggregation_rules`.
3. Store the SHA-256 hash of the shared PIN as `config.key = 'nqa_pin_hash'`. The key is not committed to GitHub; the `config` table is protected by RLS and is readable only by the Edge Function's service role.
4. Deploy `supabase/functions/nqa-api` with JWT verification disabled at the platform gateway. The function validates the app's PIN/session itself before any read or write; do not expose the service-role key.
5. Keep `config.js` pointed at the project URL, `nqa-api` endpoint, and publishable API key.
6. In the repository's **Settings → Pages**, select **GitHub Actions** as the source. The workflow in `.github/workflows/pages.yml` publishes the static frontend.

Do not commit the source workbook, PIN, PIN hash, service-role key, or Supabase credentials other than the publishable key. The publishable key is safe for a public browser only because direct table access is blocked and RLS is enabled.

## Repository files

- `index.html` — GitHub Pages interface
- `config.js` — Supabase project URL, Edge Function endpoint, and publishable key
- `supabase/migrations/` — versioned Postgres schema migrations
- `supabase/functions/nqa-api/` — authenticated API, monthly upsert, audit logging, aggregation, and Excel export
- `supabase/config.toml` — local Supabase CLI configuration
- `apps-script/` — legacy Google Sheets backend retained as a rollback/reference copy; the GitHub Pages app no longer calls it
- `.github/workflows/pages.yml` — GitHub Pages deployment
- `docs/system-plan.md` — schema, calculation rules, and operational notes

Live frontend: https://itnurse-swdcph.github.io/NQA2/
