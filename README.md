# NQA · Nursing Quality Assurance

Static, interactive UI prototype for the nursing quality indicator system at Somdet Phra Yuppharat Sawang Daen Din Hospital.

## Preview

Open `index.html` in a modern browser. The screens demonstrate the unit selector, overview, monthly entry, indicator catalog, and monthly report. The report download is a CSV demonstration; this page is not connected to Google Sheets and does not save or authenticate data.

Prototype values are fabricated for layout demonstration. The attached source workbook was used to understand the indicator catalog structure; no patient data is included. The demo login accepts any non-empty value so no shared credential is embedded in this public repository.

## Product and implementation plan

See [docs/system-plan.md](docs/system-plan.md) for the source workbook mapping, fiscal-year model, proposed Google Sheets tables, Apps Script service boundaries, IPD aggregation rules, access model, and phased delivery plan.

## Proposed stack

- Front end: static HTML/CSS/JavaScript served through GitHub Pages.
- API and spreadsheet store: Google Apps Script web app + Google Sheets.
- Reports: server-side report generation from normalized records, exported as `.xlsx`.

The current repository is a design prototype. It does not yet contain the production Apps Script integration or a populated operational database.
