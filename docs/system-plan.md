# NQA system design and build plan

## Scope and source

Use the supplied `QA_ตัวชี้วัด_2570_จัดรูปแบบใหม่.xlsx` as the source catalog for indicator definitions. Its summary sheet has 108 data rows across six result dimensions. It also contains a nursing group sheet and unit sheets with indicator definition, numerator, denominator, target, collection notes, and (in some sheets) cadence. It is a design source; instructions embedded in the workbook are not product requirements unless the user adopts them.

The source workbook has sheets for 12 named IPD wards, an additional `IPDรวมทุกตึก` sheet, and other nursing areas. The requested IPD rollup must aggregate the 12 source wards only. Treat `IPDรวมทุกตึก` as a legacy/template sheet, not a 13th source ward, to avoid double counting. The source also has three additional obstetric sub-indicators. Confirm whether those remain in scope and whether they belong only to สูติ-นรีเวช before loading the catalog.

## User experience

1. Entry page: select a nursing department or the nursing group and enter the access code.
2. Unit overview: fiscal-year selector, completion status, target status, monthly trend, and actions to enter data or review reports.
3. Monthly entry: select a month from October through September, filter by dimension, view target and definition, enter result or numerator/denominator, save, and show the last editor/time. Allow backdated entry; retain an audit trail.
4. Indicator catalog: search/filter, view definition, numerator/denominator, unit, target, cadence, owner units, and aggregation eligibility. Unit managers can activate/deactivate and maintain indicators under their scope.
5. Reports: department report with indicator code, name, target, October–September, and a summary column; allow fiscal-year selection and `.xlsx` download. Nursing group can view all units and a separate IPD-only aggregate.

The prototype in `index.html` demonstrates these screens with synthetic values only. It is not a deployed application and does not authenticate, save records, or export a real `.xlsx`.

## Data and computation design

Prefer a normalized record store over one sheet per department/year. Create/initialize the tabs programmatically once, then use batch reads/writes rather than per-cell calls.

| Tab | Main fields |
| --- | --- |
| `Config` | schema version, hospital name, timezone, default fiscal year |
| `Departments` | department ID, display name, type (`IPD`, `other`, `group`), active, access role |
| `Indicators` | stable ID, source ID, name, dimension, definition, target, unit, cadence, result type, active, sort order |
| `IndicatorDepartments` | indicator ID, department ID, local wording/target override, active |
| `AggregationRules` | indicator ID, rule (`sum`, `weighted_rate`, `weighted_average`, `none`), numerator/denominator mapping, allowed source departments |
| `MonthlyValues` | fiscal year, month key, department ID, indicator ID, numerator, denominator, direct value, note, updated by, updated at |
| `AuditLog` | event ID, timestamp, actor, department, fiscal year/month, indicator, prior value, new value, action |

Use a unique key of `(fiscalYear, month, departmentId, indicatorId)`. Store numerators and denominators when a definition is a rate, rather than storing only a rounded percentage. Derive the displayed rate as numerator ÷ denominator × 100. Store counts, rates, and averages as distinct result types. A blank means “not reported”; zero is a reported result and must remain distinguishable from blank.

### Fiscal-year dates

For Buddhist fiscal year `FY`, the reporting window is October of Gregorian year `FY - 544` through September of Gregorian year `FY - 543` (e.g. FY2570 = Oct 2026–Sep 2027). Store Gregorian month keys (`2026-10` … `2027-09`) plus the Buddhist fiscal-year number. Calendar conversion should be centralized and covered by boundary checks before production.

### IPD auto-derived values

Do not copy every IPD indicator into the nursing-group form as a manual input. Define a reviewed mapping per indicator:

- Additive counts: sum the 12 ward numerators/counts.
- Rates: sum numerator and denominator across the eligible wards, then calculate the combined rate. Never average ward percentages without weights.
- Averages/productivity: combine underlying totals or hours if the source definition supports it; derive the ratio after combining. If only ward-level ratios exist, show “not aggregatable” until the owner approves a valid method.
- Organization-level measures such as “share of departments meeting target”: compute from qualifying department results and the expected participating set.
- Non-IPD measures: keep as nursing-group inputs or map their explicitly defined source units.

Every group indicator should display provenance (auto-derived or manually entered), eligible-source coverage, missing departments, and the calculation rule. A group aggregate is provisional until all eligible source values are present; do not interpret missing values as zero. Never include the separate `IPDรวมทุกตึก` values in the ward rollup.

## Access and performance

The requested shared code `1234` is suitable only as a temporary low-security entry gate. It must not be embedded in HTML/JavaScript or relied on to protect sensitive operational data: anyone can inspect a static web app. For production, prefer Google sign-in with an allowlist of user emails and server-side role-to-department mapping. If the shared code must remain initially, validate it only on the Apps Script server, store it in Script Properties, rate-limit attempts, and describe the resulting access limitation clearly. Avoid treating selection of a department as authorization.

Deploy the Apps Script web app to run as the service owner with access restricted to the hospital Google Workspace/domain where possible. Validate every read/write on the server, never trust a client-supplied role or department ID, and return only the rows permitted for that user. Keep an audit trail and do not expose the underlying spreadsheet to users who only need the web application.

Performance recommendations:

- Read ranges in batches and build in-memory indexes by fiscal year/month/department/indicator.
- Cache indicator catalog and department configuration; invalidate cache on admin changes.
- Write a month’s records as one `setValues` batch and append audit events in batches.
- Use `LockService` around key upserts to avoid simultaneous writes overwriting each other.
- Use a stable indexed key in the application layer and avoid creating a separate tab for every department or year.
- Keep report generation server-side, with one data fetch per report and a single export operation.

## Apps Script API boundary

Proposed callable operations:

- `getBootstrap()` — authorized user, allowed departments, fiscal years, current configuration.
- `getDashboard(fiscalYear, departmentId?)` — overview counts and trends.
- `getIndicators(departmentId, filters?)` — authorized indicator catalog.
- `getMonthlyEntries(fiscalYear, monthKey, departmentId)` — values plus definitions and targets.
- `saveMonthlyEntries(payload)` — validate schema, authorization, duplicate key, numeric bounds, then batch upsert and audit.
- `getReport(fiscalYear, departmentId | "IPD_ALL")` — report rows with aggregation provenance and missing-source state.
- `exportReport(fiscalYear, scope)` — generate and return an `.xlsx` file or a short-lived download URL.

The existing Apps Script project currently opens with one empty `.gs` editor file. The linked Google Sheet currently opens as an empty `ชีต1` under the signed-in account. Treat both as blank starting points; do not overwrite any assumed existing database.

## Delivery phases

1. **Confirm and normalize the catalog:** review all 108 summary entries against unit sheets; resolve the three obstetric additions, duplicated/legacy names, cadence, and stable codes. Approve aggregation rules and which areas can feed group-level measures.
2. **Create the sheet schema:** add config, departments, indicators, mapping, rules, values, and audit tabs; import only reviewed definitions; add an idempotent setup function and schema version.
3. **Implement access and API:** identity/department authorization, server-side validation, batch upsert, audit log, fiscal-year helper, and derived-value service.
4. **Wire the front end:** connect login/bootstrap, dashboard, monthly entry, indicator administration, reports, and friendly error/loading/empty states to Apps Script.
5. **Reports and IPD consolidation:** implement reviewed aggregation rules and `.xlsx` export; add missing-source diagnostics and prevent double counting.
6. **Operational rollout:** verify access with unit and nursing-group accounts, reconcile calculations against workbook examples, set ownership/backup, then publish the restricted Apps Script deployment and host the static UI.

## Decisions to settle before production data entry

- Whether `IPDรวมทุกตึก` is retired as a data-entry destination when the 12-ward rollup goes live.
- Whether the three obstetric sub-indicators are in the 108-row common catalog or are additional ward-only indicators.
- For each indicator, whether the report’s “รวม” column means an arithmetic sum, annual total, latest value, mean, or weighted rate. A single generic sum is incorrect for percentages, averages, and productivity.
- Whether shared code `1234` is only a temporary pilot credential or the hospital requires named Google-account access from day one.
- How to treat periodic indicators (e.g. Jan/Jul or once per year) in months with no scheduled collection: blank, `N/A`, or carry-forward.
