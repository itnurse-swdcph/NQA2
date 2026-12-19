# NQA system: implementation and data rules

## User-facing behavior

- Choose one nursing department, then authenticate on the Apps Script backend.
- Enter numerator and denominator monthly for the selected Buddhist fiscal year; definitions for both fields appear beside the controls. A zero is saved as a real value; blank means not reported.
- Calculated rate/ratio is shown immediately and recalculated on the server before save.
- Backdated entry is supported. Each save keeps the editor, timestamp, previous values, and new values in `AuditLog`.
- The nursing group can open unit reports and an IPD-only rollup, and export the selected report as `.xlsx`.
- The indicator catalog page displays target, cadence, numerator/denominator definitions, aggregation rule, and review status. Nursing group can edit indicator definitions/targets.

## Database schema

`setupNQADatabase()` creates these tabs in the configured Google Sheet and imports the catalog from the workbook tabs already in that spreadsheet. It leaves existing records intact and only seeds catalog tabs that contain headers but no data.

| Tab | Role |
| --- | --- |
| `Config` | Schema version, hospital, timezone, default fiscal year |
| `Departments` | 24 nursing service departments plus the nursing group |
| `Indicators` | 108 stable NQA codes, target, cadence, formula definitions, calculation type and review state |
| `IndicatorDepartments` | Indicator applicability by department; IPD flag drives the 12-ward aggregate |
| `AggregationRules` | Rule and source review state for every indicator |
| `MonthlyValues` | One row per `(fiscalYear, monthKey, departmentId, indicatorId)` |
| `AuditLog` | Before/after values and editor/time for each write |

Source tabs from the original workbook are retained in the same private spreadsheet. The `IPDรวมทุกตึก` tab is used only as a source for definitions when needed; it is never counted as a 13th ward.

### Calculation rules

- `PERCENT`: numerator ÷ denominator × 100.
- `RATIO`: numerator ÷ denominator.
- `COUNT`: numerator is the count; denominator is not applicable.
- Annual count totals are summed. Annual verified rates are recalculated from summed numerator and denominator, not from monthly percentages.
- IPD monthly results combine the 12 requested source wards. Rates use the combined numerator and denominator. Partial coverage is labelled; missing departments are not interpreted as zero.
- Only exact source-name matches with both numerator and denominator definitions are marked `VERIFIED` and eligible for automatic rollup. Unmatched formulas remain visibly marked for review and cannot auto-roll up.

## Fiscal-year convention

FY2570 spans October 2026 through September 2027. The application stores the Buddhist fiscal-year label and a Gregorian month key (`2026-10` through `2027-09`). Month order in reports is Oct–Sep.

## Access and hosting

- Static UI lives in the public `itnurse-swdcph/NQA2` repository and publishes with `.github/workflows/pages.yml`.
- Apps Script is the server/API and is configured to run as its owner. Its spreadsheet ID and the SHA-256 PIN hash stay in Script Properties and are not in GitHub.
- GitHub Pages sends form posts into the Apps Script web app, which returns the response to the calling frame through a nonce-checked `postMessage` bridge. This avoids cross-origin `fetch` preflight.
- The current app uses the owner-requested shared entry code. Department selection is checked server-side; the client cannot choose a different department after login.
- The backend endpoint must be deployed to an audience suitable for the hospital. Leave `config.js` blank until the Apps Script `/exec` URL is known and the audience is approved.

## Current deployment state

The schema, source-derived catalog, Apps Script functions, and frontend are in place. The Apps Script setup ran successfully against the specified Google Sheet, which now contains the source workbook tabs and normalized NQA tabs: 108 indicators, 24 service departments plus the nursing group, and 1,213 indicator-to-department mappings. Updated application source and the Pages workflow are in the public repository; the private indicator catalog and spreadsheet settings are excluded. The Apps Script web-app deployment requires an audience choice because that setting controls access to hospital operational data. The Pages workflow is ready, but GitHub's connected API could not create the initial Pages site; an owner must enable GitHub Pages in repository Settings → Pages and select GitHub Actions. `config.js` is intentionally blank until the web app is deployed.
