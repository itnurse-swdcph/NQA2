# NQA system: Supabase data and operational rules

## User-facing behavior

- Choose a nursing department and authenticate with the shared PIN.
- Enter numerator and denominator monthly for the selected Buddhist fiscal year; definitions for both fields appear beside the controls. Zero is a value; blank means not reported.
- Calculated rates are shown immediately and recalculated on the server before save.
- Backdated entry is supported. Each save records the editor, timestamp, old values, and new values in `audit_log`.
- The nursing group can open unit reports and an IPD-only rollup over the 12 requested IPD units, and export the selected report as `.xlsx`.
- The indicator catalog page displays target, cadence, numerator/denominator definitions, aggregation rule, and review status. The nursing group can edit shared indicator definitions and targets.

## Data model

The normalized catalog was imported from the source Google Sheet. The workbook remains an archival source/backup and is no longer used by the GitHub Pages app.

| Table | Role |
| --- | --- |
| `config` | Hospital, timezone, default fiscal year, and server-only PIN hash |
| `departments` | 24 nursing service departments plus the nursing group |
| `indicators` | 108 NQA codes, targets, cadence, formula definitions, calculation type, and review state |
| `indicator_departments` | Applicability by department; `is_ipd` drives the 12-ward aggregate |
| `aggregation_rules` | Rule and source review state for each indicator |
| `monthly_values` | One row per `(fiscal_year, month_key, department_id, indicator_id)` |
| `audit_log` | Before/after values and editor/time for every write |
| `app_sessions` | Hashed, six-hour Edge Function session tokens |
| `login_attempts` | Hashed client keys and timestamps for PIN rate limiting |

The `IPDรวมทุกตึก` worksheet is used only as a source of definitions when the catalog was imported; it is never counted as a 13th ward. At migration time, the original sheet had zero rows in `MonthlyValues` and zero rows in `AuditLog`, so the new Supabase tables begin with no historical monthly entries.

### Calculation rules

- `PERCENT`: numerator ÷ denominator × 100.
- `RATIO`: numerator ÷ denominator.
- `COUNT`: numerator is the count; denominator is not applicable.
- Annual count totals are summed. Annual verified rates are recalculated from summed numerator and denominator, not from monthly percentages.
- IPD monthly results combine the 12 source wards. Rates use the combined numerator and denominator. Partial coverage is labelled; missing departments are not interpreted as zero.
- Only exact source-name matches with both numerator and denominator definitions are marked `VERIFIED` and eligible for automatic rollup. Unmatched formulas remain marked for review and cannot auto-roll up.

## Fiscal-year convention

FY2570 spans October 2026 through September 2027. The application stores the Buddhist fiscal-year label and a Gregorian month key (`2026-10` through `2027-09`). Month order in reports is Oct–Sep.

## Security and hosting

- Static UI lives in the public `itnurse-swdcph/NQA2` repository and publishes with `.github/workflows/pages.yml`.
- Supabase Edge Function `nqa-api` is the only data API used by GitHub Pages. It checks the PIN on login, issues opaque random sessions, stores only a hash of each token, expires sessions after six hours, checks department scope, and applies a per-client failed-login limit.
- The function runs with server-side service-role access. The service-role key is never included in browser files. The public `config.js` contains only the Supabase publishable key.
- Every public-schema table has RLS enabled. Direct table privileges are revoked from `anon` and `authenticated`; the public browser must use the Edge Function.
- The PIN hash is stored in the `config` table and is accessible only to the function's service role. The PIN/hash is not committed to GitHub.
- The function accepts requests from the GitHub Pages site and the local development preview. It validates its app session independently of Supabase Auth, so `verify_jwt` is deliberately disabled at the function gateway.
- The Apps Script project and original Google Sheet remain as legacy rollback/reference copies. The current GitHub Pages frontend points only to Supabase.

## Current migration state

The Supabase schema migration was applied to project `fjmgspmxsgdlyxubefju`. Catalog import contains 25 departments, 108 indicators, 1,213 indicator-to-department mappings, and 108 aggregation rules. `monthly_values` and `audit_log` were empty in the source sheet when checked. Security checks confirmed RLS on the tables and no direct `anon` SELECT privileges. The Edge Function and GitHub Pages cutover are deployed in the current release; verify the live login and read-only report before routine use.
