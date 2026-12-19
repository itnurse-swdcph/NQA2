# NQA · Nursing Quality Assurance

Modern monthly indicator entry and reporting for the Nursing Mission of Somdet Phra Yuppharat Sawang Daen Din Hospital.

## Architecture

- **Frontend:** static `index.html` and `config.js`, deployed from this repository with GitHub Pages.
- **Backend:** Google Apps Script in `apps-script/Code.gs`; serves the in-script UI and a form-post bridge for GitHub Pages.
- **Database:** the private Google Sheet selected in Apps Script Script Properties. The workbook’s original tabs stay inside that spreadsheet; normalized app tabs are created by `setupNQADatabase()`.
- **Catalog:** built server-side from the private workbook tabs. Indicator and department data are intentionally not committed to this public repository.

The browser interface collects monthly numerator and denominator values, shows each definition, and calculates the result. The backend checks the selected department, saves one record per fiscal-year/month/department/indicator, and appends an audit event. FY2570 is Oct 2026–Sep 2027. Group reports include unit views and an IPD-only rollup over the requested 12 IPD units.

## Setup

1. In Apps Script **Project Settings → Script Properties**, set `NQA_SPREADSHEET_ID` and `NQA_PIN_HASH`. The PIN hash is generated server-side; keep both properties out of GitHub.
2. Keep the source workbook tabs and normalized database tabs together in the configured spreadsheet, then run `setupNQADatabase()` once. The function creates missing tabs and imports 108 indicators and their unit mappings from the private source workbook tabs.
3. Deploy the Apps Script project as a web app. Set the deployment audience to the hospital’s approved access policy.
4. Put the deployed `/exec` URL in `config.js` as `gasWebAppUrl`.
5. In the repository's **Settings → Pages**, select **GitHub Actions** as the build and deployment source. The workflow in `.github/workflows/pages.yml` publishes the static frontend.

Do not commit the source workbook, normalized catalog, PIN, PIN hash, or Script Properties. The public GitHub repository contains application source only.

## Repository files

- `index.html` — GitHub Pages interface
- `config.js` — Apps Script web app URL; leave empty until deployment is approved
- `apps-script/Code.gs` — spreadsheet schema, catalog import, API, monthly upsert, audit log, group aggregation, and `.xlsx` export
- `apps-script/Index.html` — optional Apps Script-hosted interface
- `.github/workflows/pages.yml` — GitHub Pages deployment
- `docs/system-plan.md` — data and operational notes

The Apps Script web app is deployed and GitHub Actions successfully published the frontend at https://itnurse-swdcph.github.io/NQA2/. The app runs as its owner and is accessible to anyone with its link; department selection and the shared entry code are checked by the backend. The connected Google Sheet remains the database. The deployment audience was chosen by the system owner; review this access policy before sharing the link beyond authorized staff.
