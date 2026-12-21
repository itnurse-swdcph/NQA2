import { createClient } from "npm:@supabase/supabase-js@2.95.0";
import * as XLSX from "npm:xlsx@0.18.5";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PERSONNEL_API_URL = "https://cdhcparkigajxiiyjzjm.supabase.co/functions/v1/nqa-personnel";
const PERSONNEL_API_KEY = "sb_publishable_S7YJQGmgp0RIlvLsHpKB4Q_OFD0kmfL";
const db = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const GROUP_ID = "nursing_group";
const IPD_IDS = [
  "ipd_pediatrics", "ipd_med_female", "ipd_med_male", "ipd_parichat",
  "ipd_monk", "ipd_stroke", "ipd_puangchompoo", "ipd_obgyn",
  "ipd_surgery", "ipd_orthopedics", "ipd_rakjai", "ipd_chemotherapy",
];
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin",
};
const MONTH_NAMES = ["ต.ค.", "พ.ย.", "ธ.ค.", "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย."];
const CALENDAR_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const COST_FIELDS = ["ot_1h", "ot_2h", "ot_4h", "ot_8h", "ot_rate_2", "refer_duty", "evening_night_shift", "daily_wage", "pts", "p4p", "medical_reimbursement", "training_education"] as const;
const COST_LABELS: Record<string, string> = {
  ot_1h: "OT 1 ชั่วโมง", ot_2h: "OT 2 ชั่วโมง", ot_4h: "OT 4 ชั่วโมง", ot_8h: "OT 8 ชั่วโมง",
  ot_rate_2: "OT Rate 2", refer_duty: "ค่าเวร Refer", evening_night_shift: "ค่าเวรบ่ายดึก",
  daily_wage: "ค่าจ้างลูกจ้างรายวัน", pts: "พตส.", p4p: "P4P",
  medical_reimbursement: "ค่ารักษาพยาบาล (เบิกทดแทนกรณีสำรองจ่าย)", training_education: "ค่าใช้จ่ายการอบรม/ศึกษาต่อ",
};

type User = { departmentId: string; type: string; name: string; role: "group" | "unit" };
type Indicator = Record<string, any> & { indicatorId: string; resultType: string };
type MonthlyValue = Record<string, any> & { indicatorId: string; departmentId: string };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" },
  });
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error ?? "เกิดข้อผิดพลาด");
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

async function rows<T = any>(table: string, configure: (query: any) => any = (q) => q): Promise<T[]> {
  const result: T[] = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await configure(db.from(table).select("*")).range(start, start + 999);
    if (error) throw error;
    result.push(...(data ?? []));
    if (!data || data.length < 1000) return result;
  }
}

function validYear(value: unknown): number {
  const year = Number(value);
  if (!Number.isInteger(year) || year < 2560 || year > 2600) throw new Error("ปีงบประมาณไม่ถูกต้อง");
  return year;
}

function validMonth(value: unknown): number {
  const month = Number(value);
  if (!Number.isInteger(month) || month < 0 || month > 11) throw new Error("เดือนไม่ถูกต้อง");
  return month;
}

async function callPersonnel(action: "roster" | "summary", token: string) {
  const response = await fetch(PERSONNEL_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: PERSONNEL_API_KEY, Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.error) throw new Error(body.error || "เชื่อมต่อทะเบียนบุคลากรไม่ได้");
  return body.result;
}

function costMonth(year: number, month: number) {
  const part = monthList(year)[month];
  return { monthKey: part.key, monthIndex: month };
}

async function updateNqa009Unit(departmentId: string, year: number, monthIndex: number, sharedScopeId: string, staffCount: number, mapped = true) {
  const { monthKey } = costMonth(year, monthIndex);
  const stored = await rows<any>("staff_cost_entries", (q) => q.eq("fiscal_year", year).eq("month_key", monthKey).eq("department_id", sharedScopeId));
  const complete = mapped && staffCount > 0 && stored.length >= staffCount;
  const updatedAt = new Date().toISOString();
  const calculatedValue = complete ? 100 : 0;
  const { error } = await db.from("monthly_values").upsert({
    record_key: [year, monthKey, departmentId, "NQA-009"].join("|"), fiscal_year: year, month_key: monthKey,
    month_index: monthIndex, department_id: departmentId, indicator_id: "NQA-009", numerator: complete ? 1 : 0,
    denominator: 1, calculated_value: calculatedValue,
    note: mapped ? `${stored.length}/${staffCount} บุคลากรบันทึกค่าใช้จ่ายครบ` : "ยังไม่เชื่อมทะเบียนบุคลากร",
    updated_by: "ระบบค่าใช้จ่ายบุคลากร", updated_at: updatedAt,
  }, { onConflict: "fiscal_year,month_key,department_id,indicator_id" });
  if (error) throw error;
  return { complete, enteredCount: stored.length, staffCount };
}

async function refreshNqa009Group(token: string, year: number, monthIndex: number) {
  const rosterSummary = await callPersonnel("summary", token);
  const mapped = new Map((rosterSummary.departments || []).map((entry: any) => [entry.departmentId, entry]));
  const months = monthIndex < 0 ? Array.from({ length: 12 }, (_, i) => i) : [monthIndex];
  const periodRows = await rows<any>("staff_cost_entries", (q) => q.eq("fiscal_year", year));
  const departments = await rows<any>("departments", (q) => q.eq("active", true));
  const unitRows = months.flatMap((selectedMonth) => {
    const monthKey = costMonth(year, selectedMonth).monthKey;
    const costRows = periodRows.filter((row) => row.month_key === monthKey);
    return departments.filter((department) => department.type !== "GROUP").map((department) => {
      const roster: any = mapped.get(department.department_id) || {};
      const sharedScopeId = roster.sharedScopeId || department.department_id;
      const enteredCount = costRows.filter((row) => row.department_id === sharedScopeId).length;
      const staffCount = Number(roster.count || 0);
      const complete = Boolean(roster.mapped) && staffCount > 0 && enteredCount >= staffCount;
      return {
        record_key: [year, monthKey, department.department_id, "NQA-009"].join("|"), fiscal_year: year,
        month_key: monthKey, month_index: selectedMonth, department_id: department.department_id, indicator_id: "NQA-009",
        numerator: complete ? 1 : 0, denominator: 1, calculated_value: complete ? 100 : 0,
        note: roster.mapped ? `${enteredCount}/${staffCount} บุคลากรบันทึกค่าใช้จ่ายครบ` : "ยังไม่เชื่อมทะเบียนบุคลากร",
        updated_by: "ระบบค่าใช้จ่ายบุคลากร", updated_at: new Date().toISOString(),
      };
    });
  });
  if (unitRows.length) {
    const { error } = await db.from("monthly_values").upsert(unitRows, { onConflict: "fiscal_year,month_key,department_id,indicator_id" });
    if (error) throw error;
  }
}

async function getStaffCosts(token: string, fiscalYear: unknown, monthIndex: unknown) {
  const user = await authenticated(token);
  if (user.type === "GROUP") throw new Error("กลุ่มการพยาบาลดูได้เฉพาะรายงานยอดรวม");
  const year = validYear(fiscalYear), month = validMonth(monthIndex), roster = await callPersonnel("roster", token);
  if (!roster.mapped) return { departmentId: user.departmentId, mapped: false, staff: [], entries: [] };
  const sharedScopeId = String(roster.sharedScopeId || user.departmentId), monthKey = costMonth(year, month).monthKey;
  const stored = await rows<any>("staff_cost_entries", (q) => q.eq("fiscal_year", year).eq("month_key", monthKey).eq("department_id", sharedScopeId));
  const byId = new Map(stored.map((entry) => [entry.personnel_id, entry]));
  const staff = (roster.staff || []).map((person: any) => ({
    id: person.id, displayName: person.displayName, saved: byId.has(person.id),
    amounts: byId.get(person.id) ? Object.fromEntries(COST_FIELDS.map((field) => [field, Number(byId.get(person.id)[field])])) : null,
    updatedAt: byId.get(person.id)?.updated_at || "",
  }));
  const totals = Object.fromEntries(COST_FIELDS.map((field) => [field, stored.reduce((sum, row) => sum + Number(row[field] || 0), 0)]));
  await updateNqa009Unit(user.departmentId, year, month, sharedScopeId, roster.count, true);
  return { departmentId: user.departmentId, sharedScopeId, mapped: true, staff, savedCount: stored.length, staffCount: roster.count, totals };
}

async function saveStaffCost(token: string, payload: any) {
  const user = await authenticated(token);
  if (user.type === "GROUP") throw new Error("กลุ่มการพยาบาลไม่มีสิทธิ์บันทึกยอดรายบุคคล");
  const year = validYear(payload?.fiscalYear), month = validMonth(payload?.monthIndex), roster = await callPersonnel("roster", token);
  if (!roster.mapped) throw new Error("หน่วยงานนี้ยังไม่เชื่อมกับทะเบียนบุคลากร");
  const person = (roster.staff || []).find((entry: any) => entry.id === payload?.personnelId);
  if (!person) throw new Error("ไม่พบรายชื่อบุคลากรในหน่วยงานนี้");
  const amounts: Record<string, number> = {};
  for (const field of COST_FIELDS) {
    const value = payload?.amounts?.[field];
    if (value === "" || value === null || typeof value === "undefined") throw new Error(`กรุณากรอก${COST_LABELS[field]} (ใส่ 0 หากไม่มีค่าใช้จ่าย)`);
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount < 0) throw new Error(`${COST_LABELS[field]} ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป`);
    amounts[field] = amount;
  }
  const { monthKey } = costMonth(year, month);
  const sharedScopeId = String(roster.sharedScopeId || user.departmentId);
  const { error } = await db.from("staff_cost_entries").upsert({
    fiscal_year: year, month_key: monthKey, month_index: month, department_id: sharedScopeId,
    personnel_id: person.id, personnel_name: person.displayName, ...amounts, updated_by: user.name, updated_at: new Date().toISOString(),
  }, { onConflict: "fiscal_year,month_key,department_id,personnel_id" });
  if (error) throw error;
  const progress = await updateNqa009Unit(user.departmentId, year, month, sharedScopeId, roster.count, true);
  return { ok: true, ...progress, sharedScopeId };
}

async function getStaffCostSummary(token: string, fiscalYear: unknown, monthIndex: unknown, refreshIndicators = true) {
  const user = await authenticated(token);
  if (user.type !== "GROUP") throw new Error("เฉพาะกลุ่มการพยาบาลที่ดูยอดรวมได้");
  const year = validYear(fiscalYear), month = validMonth(monthIndex);
  if (refreshIndicators) await refreshNqa009Group(token, year, month);
  const rosterSummary = await callPersonnel("summary", token);
  const roster = new Map((rosterSummary.departments || []).map((entry: any) => [entry.departmentId, entry]));
  const monthKey = costMonth(year, month).monthKey;
  const [stored, departments] = await Promise.all([
    rows<any>("staff_cost_entries", (q) => q.eq("fiscal_year", year).eq("month_key", monthKey)),
    rows<any>("departments", (q) => q.eq("active", true)),
  ]);
  const fieldsTotal = (entries: any[]) => Object.fromEntries(COST_FIELDS.map((field) => [field, entries.reduce((sum, row) => sum + Number(row[field] || 0), 0)]));
  const grouped = new Map<string, any[]>();
  for (const row of stored) grouped.set(row.department_id, [...(grouped.get(row.department_id) || []), row]);
  const reports = departments.filter((department) => department.type !== "GROUP").map((department) => {
    const source: any = roster.get(department.department_id) || {};
    const sharedScopeId = source.sharedScopeId || department.department_id;
    const entries = grouped.get(sharedScopeId) || [];
    const staffCount = Number(source.count || 0), enteredCount = entries.length;
    return {
      departmentId: department.department_id, departmentName: department.name, sharedScopeId,
      mapped: Boolean(source.mapped), staffCount, enteredCount,
      complete: Boolean(source.mapped) && staffCount > 0 && enteredCount >= staffCount,
      totals: fieldsTotal(entries),
    };
  });
  const uniqueEntries = [...grouped.values()].flat();
  return { fiscalYear: year, monthIndex: month, fields: COST_FIELDS.map((id) => ({ id, label: COST_LABELS[id] })), departments: reports, totals: fieldsTotal(uniqueEntries), completeDepartments: reports.filter((row) => row.complete).length, departmentCount: reports.length };
}

async function getStaffCostYearSummary(token: string, fiscalYear: unknown, selectedMonth: unknown, refreshIndicators = true) {
  const user = await authenticated(token);
  if (user.type !== "GROUP") throw new Error("เฉพาะกลุ่มการพยาบาลที่ดูยอดรวมได้");
  const year = validYear(fiscalYear), selected = validMonth(selectedMonth);
  if (refreshIndicators) await refreshNqa009Group(token, year, selected);
  const [rosterSummary, stored, departments] = await Promise.all([
    callPersonnel("summary", token),
    rows<any>("staff_cost_entries", (q) => q.eq("fiscal_year", year)),
    rows<any>("departments", (q) => q.eq("active", true)),
  ]);
  const roster = new Map((rosterSummary.departments || []).map((entry: any) => [entry.departmentId, entry]));
  const fieldsTotal = (entries: any[]) => Object.fromEntries(COST_FIELDS.map((field) => [field, entries.reduce((sum, row) => sum + Number(row[field] || 0), 0)]));
  const uniqueByMonthScope = new Map<string, any[]>();
  for (const row of stored) {
    const key = `${row.month_key}|${row.department_id}`;
    uniqueByMonthScope.set(key, [...(uniqueByMonthScope.get(key) || []), row]);
  }
  const monthly = monthList(year).map((month) => {
    const entries = [...uniqueByMonthScope.entries()].filter(([key]) => key.startsWith(`${month.key}|`)).flatMap(([, rows]) => rows);
    const monthGroups = new Map<string, any[]>();
    for (const row of entries) monthGroups.set(row.department_id, [...(monthGroups.get(row.department_id) || []), row]);
    const eligibleDepartments = departments.filter((department) => department.type !== "GROUP");
    const reports = eligibleDepartments.map((department) => {
      const source: any = roster.get(department.department_id) || {};
      const scope = source.sharedScopeId || department.department_id;
      const values = monthGroups.get(scope) || [], staffCount = Number(source.count || 0);
      return { departmentId: department.department_id, complete: Boolean(source.mapped) && staffCount > 0 && values.length >= staffCount };
    });
    const totals = fieldsTotal(entries);
    const totalAmount = COST_FIELDS.reduce((sum, field) => sum + Number(totals[field] || 0), 0);
    return { monthIndex: month.index, monthKey: month.key, label: month.label, enteredCount: entries.length, totals, totalAmount,
      completeDepartments: reports.filter((row) => row.complete).length, departmentCount: reports.length };
  });
  const departmentReports = departments.filter((department) => department.type !== "GROUP").map((department) => {
    const source: any = roster.get(department.department_id) || {};
    const sharedScopeId = source.sharedScopeId || department.department_id;
    const staffCount = Number(source.count || 0);
    const departmentMonths = monthList(year).map((month) => {
      const entries = stored.filter((row) => row.month_key === month.key && row.department_id === sharedScopeId);
      return { enteredCount: entries.length, staffCount, complete: Boolean(source.mapped) && staffCount > 0 && entries.length >= staffCount, totals: fieldsTotal(entries) };
    });
    const annualRows = stored.filter((row) => row.department_id === sharedScopeId);
    return { departmentId: department.department_id, departmentName: department.name, sharedScopeId,
      mapped: Boolean(source.mapped), staffCount, months: departmentMonths, totals: fieldsTotal(annualRows) };
  });
  const annualEntries = [...uniqueByMonthScope.values()].flat();
  const totals = fieldsTotal(annualEntries);
  return { fiscalYear: year, selectedMonth: selected, fields: COST_FIELDS.map((id) => ({ id, label: COST_LABELS[id] })),
    monthly, departments: departmentReports, totals, enteredCount: annualEntries.length, totalAmount: COST_FIELDS.reduce((sum, field) => sum + Number(totals[field] || 0), 0) };
}

function monthList(fiscalYear: number) {
  const firstYear = fiscalYear - 544;
  return MONTH_NAMES.map((label, index) => {
    const gregorianYear = firstYear + (index > 2 ? 1 : 0);
    const gregorianMonth = index < 3 ? index + 10 : index - 2;
    return {
      index,
      label,
      year: gregorianYear + 543,
      key: `${gregorianYear}-${String(gregorianMonth).padStart(2, "0")}`,
    };
  });
}

function isScheduledThisMonth(cadence: unknown, monthIndex: number): boolean {
  const text = String(cadence ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!text) return true;
  if (/รายเดือน|monthly/.test(text)) return true;
  if (/(?:1\s*ปี|ปีละครั้ง|ปีละ\s*1)/.test(text)) return monthIndex === 11;
  const date = text.match(/\b\d{4}-(0[1-9]|1[0-2])-\d{2}\b/);
  if (date) return (Number(date[1]) + 2) % 12 === monthIndex;
  const explicit: number[] = [];
  CALENDAR_MONTHS.forEach((month, calendarIndex) => {
    const short = month.replaceAll(".", "\\.");
    if (new RegExp(short).test(text)) explicit.push((calendarIndex + 3) % 12);
  });
  const dateMatch = text.match(/(?:^|\D)(\d{1,2})\s*ก\.?ย\.?/);
  if (dateMatch) explicit.push(11);
  if (explicit.length) return explicit.includes(monthIndex);
  if (/รอบสำรวจ/.test(text)) return false;
  return true;
}

function explicitAggregationMode(indicator: Indicator): "COUNT_PASSING_UNITS" | "SUM_INPUTS" | "WEIGHTED_RATE" | "MANUAL" | "" {
  const rule = String(indicator.aggregationRule ?? "").trim().toUpperCase();
  if (["COUNT_PASSING_UNITS", "SUM_INPUTS", "WEIGHTED_RATE", "MANUAL"].includes(rule)) return rule as any;
  return "";
}

function meetsTarget(value: number, target: unknown): boolean | null {
  const text = String(target ?? "").replace(/\s/g, "").replace(/,/g, "");
  let match = text.match(/^(?:≥|>=)(-?\d+(?:\.\d+)?)$/);
  if (match) return value >= Number(match[1]);
  match = text.match(/^(?:≤|<=)(-?\d+(?:\.\d+)?)$/);
  if (match) return value <= Number(match[1]);
  match = text.match(/^>(-?\d+(?:\.\d+)?)$/);
  if (match) return value > Number(match[1]);
  match = text.match(/^<(-?\d+(?:\.\d+)?)$/);
  if (match) return value < Number(match[1]);
  match = text.match(/^=(-?\d+(?:\.\d+)?)$/);
  if (match) return value === Number(match[1]);
  return null;
}

function deriveGroupValue(indicator: Indicator, applicableLinks: any[], allValues: any[], monthKey: string) {
  const mode = explicitAggregationMode(indicator);
  if (!applicableLinks.length || mode === "MANUAL" || indicator.mappingStatus !== "VERIFIED" || indicator.resultType === "DIRECT") return null;
  const departments = new Set(applicableLinks.map((link) => link.department_id));
  const sourceRows = allValues.filter((row) => row.month_key === monthKey && row.indicator_id === indicator.indicatorId && departments.has(row.department_id));
  const base: any = { coverage: sourceRows.length, total: applicableLinks.length, sourceCoverage: `${sourceRows.length}/${applicableLinks.length}` };
  if (sourceRows.length < applicableLinks.length) return { ...base, status: "waiting", value: null, numerator: "", denominator: "", calculatedValue: "" };
  if (mode === "COUNT_PASSING_UNITS") {
    const passed = sourceRows.map((row) => meetsTarget(Number(row.calculated_value), indicator.target));
    if (passed.some((value) => value === null)) return { ...base, status: "review", value: null, numerator: "", denominator: "", calculatedValue: "" };
    const numerator = passed.filter(Boolean).length, denominator = applicableLinks.length;
    const value = numerator / denominator * (Number(indicator.multiplier) || 100);
    return { ...base, status: "reported", numerator, denominator, calculatedValue: value, value };
  }
  const numerator = sourceRows.reduce((sum, row) => sum + Number(row.numerator || 0), 0);
  if (indicator.resultType === "COUNT") return { ...base, status: "reported", numerator, denominator: "", calculatedValue: numerator, value: numerator };
  const denominator = sourceRows.reduce((sum, row) => sum + Number(row.denominator || 0), 0);
  const value = denominator ? numerator / denominator * indicatorMultiplier(indicator) : null;
  return { ...base, status: value === null ? "review" : "reported", numerator, denominator, calculatedValue: value ?? "", value };
}

function camelIndicator(row: any): Indicator {
  return {
    indicatorId: row.indicator_id,
    sourceNumber: row.source_number,
    dimension: row.dimension,
    name: row.name,
    target: row.target,
    cadence: row.cadence,
    applicableUnitCount: row.applicable_unit_count,
    sourceUnitList: row.source_unit_list,
    sourceNote: row.source_note,
    groupApplicable: row.group_applicable,
    resultType: row.result_type,
    multiplier: Number(row.multiplier) || 1,
    numeratorDefinition: row.numerator_definition,
    denominatorDefinition: row.denominator_definition,
    aggregationRule: row.aggregation_rule,
    mappingStatus: row.mapping_status,
    mappingConfidence: Number(row.mapping_confidence) || 0,
    formulaSourceSheet: row.formula_source_sheet,
    formulaSourceName: row.formula_source_name,
    formulaCandidateName: row.formula_candidate_name,
    active: row.active,
  };
}

function camelDepartment(row: any) {
  return { departmentId: row.department_id, name: row.name, type: row.type, active: row.active, sourceSheet: row.source_sheet };
}

function camelValue(row: any) {
  return {
    indicatorId: row.indicator_id,
    departmentId: row.department_id,
    numerator: row.numerator == null ? "" : Number(row.numerator),
    denominator: row.denominator == null ? "" : Number(row.denominator),
    calculatedValue: row.calculated_value == null ? "" : Number(row.calculated_value),
    note: row.note ?? "",
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
    fiscalYear: row.fiscal_year,
    monthKey: row.month_key,
  };
}

function parseIndicatorSubitems(note: unknown) {
  try {
    const parsed = JSON.parse(String(note ?? ""));
    return parsed?.format === "NQA_SUBITEMS_V1" && Array.isArray(parsed.items) ? parsed.items : null;
  } catch { return null; }
}

function indicatorMultiplier(indicator: Indicator): number {
  const multiplier = Number(indicator.multiplier);
  if (["NQA-001", "NQA-002"].includes(indicator.indicatorId) && indicator.resultType === "PERCENT" && multiplier === 1) return 100;
  return multiplier || 1;
}

async function authenticated(token: string): Promise<User> {
  if (!token) throw new Error("เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่");
  const hash = await sha256(token);
  const { data, error } = await db.from("app_sessions")
    .select("department_id,expires_at,departments!app_sessions_department_id_fkey(department_id,name,type,active)")
    .eq("token_hash", hash).maybeSingle();
  if (error) throw error;
  const department = Array.isArray(data?.departments) ? data.departments[0] : data?.departments;
  if (!data || Date.parse(data.expires_at) <= Date.now() || !department || !department.active) {
    if (data) await db.from("app_sessions").delete().eq("token_hash", hash);
    throw new Error("เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่");
  }
  return { departmentId: department.department_id, type: department.type, name: department.name, role: department.type === "GROUP" ? "group" : "unit" };
}

async function permittedDepartment(user: User, requested?: string) {
  const departmentId = requested || user.departmentId;
  if (user.type !== "GROUP" && departmentId !== user.departmentId) throw new Error("ไม่มีสิทธิ์เข้าถึงหน่วยงานนี้");
  if (user.type === "GROUP" && departmentId !== GROUP_ID) {
    const { data, error } = await db.from("departments").select("department_id")
      .eq("department_id", departmentId).eq("active", true).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("ไม่พบหน่วยงาน");
  }
  return departmentId;
}

async function indicatorList(user: User) {
  const indicators = (await rows<any>("indicators", (q) => q.eq("active", true))).map(camelIndicator);
  if (user.type === "GROUP") return indicators.filter((i) => i.groupApplicable).sort((a, b) => a.indicatorId.localeCompare(b.indicatorId, "en", { numeric: true }));
  const links = await rows<any>("indicator_departments", (q) => q.eq("department_id", user.departmentId).eq("active", true));
  const ids = new Set(links.map((link) => link.indicator_id));
  return indicators.filter((i) => ids.has(i.indicatorId)).sort((a, b) => a.indicatorId.localeCompare(b.indicatorId, "en", { numeric: true }));
}

async function login(departmentId: string, pin: string, request: Request) {
  const { data: config, error: configError } = await db.from("config").select("value").eq("key", "nqa_pin_hash").maybeSingle();
  if (configError) throw configError;
  const pinHash = config?.value ?? "";
  if (!pinHash) throw new Error("ยังไม่ได้ตั้งค่ารหัสผ่านระบบ");
  const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const clientKeyHash = await sha256(`${pinHash}:${ip}`);
  const cutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const attempts = await rows<any>("login_attempts", (q) => q.eq("client_key_hash", clientKeyHash).gte("attempted_at", cutoff));
  if (attempts.length >= 8) throw new Error("พยายามเข้าสู่ระบบหลายครั้งเกินไป กรุณารอ 15 นาที");

  const { data: department, error: departmentError } = await db.from("departments")
    .select("department_id,name,type,active").eq("department_id", departmentId).eq("active", true).maybeSingle();
  if (departmentError) throw departmentError;
  if (!department || await sha256(String(pin || "")) !== pinHash) {
    await db.from("login_attempts").insert({ client_key_hash: clientKeyHash });
    throw new Error("รหัสผ่านไม่ถูกต้อง");
  }
  await db.from("login_attempts").delete().eq("client_key_hash", clientKeyHash);
  const token = `${crypto.randomUUID()}${crypto.randomUUID()}`;
  const expiresAt = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
  const { error } = await db.from("app_sessions").insert({
    token_hash: await sha256(token), department_id: department.department_id, expires_at: expiresAt,
  });
  if (error) throw error;
  await db.from("app_sessions").delete().lt("expires_at", new Date().toISOString());
  return { token, departmentId: department.department_id, name: department.name, type: department.type, role: department.type === "GROUP" ? "group" : "unit" };
}

async function getBootstrap(token: string) {
  const user = await authenticated(token);
  const [departments, indicators] = await Promise.all([
    rows<any>("departments", (q) => q.eq("active", true)),
    indicatorList(user),
  ]);
  return {
    user, departments: departments.map(camelDepartment), indicators,
    years: [2570, 2569, 2568, 2567], months: monthList(2570),
  };
}

async function getIndicators(token: string, view = "scope", fiscalYear?: unknown, monthIndex?: unknown) {
  const user = await authenticated(token);
  if (user.type !== "GROUP" || view !== "all") return indicatorList(user);
  const [rawIndicators, links, departments] = await Promise.all([
    rows<any>("indicators", (q) => q.eq("active", true)),
    rows<any>("indicator_departments", (q) => q.eq("active", true)),
    rows<any>("departments", (q) => q.eq("active", true)),
  ]);
  const names = new Map(departments.filter((department) => department.type !== "GROUP").map((department) => [department.department_id, department.name]));
  const year = validYear(fiscalYear ?? 2570), month = validMonth(monthIndex ?? 0), monthKey = monthList(year)[month].key;
  const itemRows = await rows<any>("monthly_values", (q) => q.eq("fiscal_year", year).eq("month_key", monthKey));
  return rawIndicators.filter((row) => row.group_applicable || links.some((link) => link.indicator_id === row.indicator_id && link.department_id !== GROUP_ID))
    .map((row) => {
      const applicableDepartments = [...new Set(links.filter((link) => link.indicator_id === row.indicator_id && link.department_id !== GROUP_ID).map((link) => names.get(link.department_id)).filter(Boolean))];
      const departmentLists = ["NQA-001", "NQA-002"].includes(row.indicator_id) ? itemRows
        .filter((value) => value.indicator_id === row.indicator_id && value.department_id !== GROUP_ID)
        .map((value) => ({ departmentName: names.get(value.department_id) || value.department_id, items: parseIndicatorSubitems(value.note)?.map((item: any) => String(item.name || "")).filter(Boolean) || [] }))
        .filter((entry) => entry.items.length) : [];
      return { ...camelIndicator(row), applicableDepartments, departmentLists };
    }).sort((a, b) => a.indicatorId.localeCompare(b.indicatorId, "en", { numeric: true }));
}

async function updateIndicator(token: string, indicatorId: string, patch: Record<string, unknown>) {
  const user = await authenticated(token);
  if (user.type !== "GROUP") throw new Error("เฉพาะกลุ่มการพยาบาลที่จัดการนิยามกลางได้");
  const allowed = ["target", "cadence", "numerator_definition", "denominator_definition", "mapping_status", "aggregation_rule", "active"];
  const mapped: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch ?? {})) {
    const column = key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
    if (allowed.includes(column)) mapped[column] = value;
  }
  if (typeof mapped.aggregation_rule === "string") {
    const mode = mapped.aggregation_rule.trim().toUpperCase();
    if (mode && !["SUM_INPUTS", "COUNT_PASSING_UNITS", "MANUAL"].includes(mode)) throw new Error("วิธีรวมข้อมูลไม่ถูกต้อง");
    mapped.aggregation_rule = mode || null;
  }
  const { data, error } = await db.from("indicators").update({ ...mapped, updated_at: new Date().toISOString() })
    .eq("indicator_id", indicatorId).select("indicator_id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("ไม่พบตัวชี้วัด");
  if (mapped.mapping_status || mapped.aggregation_rule) {
    await db.from("aggregation_rules").upsert({
      indicator_id: indicatorId, mapping_status: mapped.mapping_status ?? "REVIEW_FORMULA",
      rule: mapped.aggregation_rule ?? null,
    }, { onConflict: "indicator_id" });
  }
  return { ok: true };
}

async function getMonthlyEntries(token: string, fiscalYear: unknown, monthIndex: unknown, departmentId?: string, refreshIndicators = true) {
  const user = await authenticated(token);
  const year = validYear(fiscalYear), month = validMonth(monthIndex), depId = await permittedDepartment(user, departmentId);
  if (depId === GROUP_ID && refreshIndicators) await refreshNqa009Group(token, year, month);
  const monthKey = monthList(year)[month].key;
  const [allIndicators, links, values] = await Promise.all([
    rows<any>("indicators", (q) => q.eq("active", true)),
    rows<any>("indicator_departments", (q) => q.eq("active", true)),
    rows<any>("monthly_values", (q) => q.eq("fiscal_year", year).eq("month_key", monthKey)),
  ]);
  const applicable = depId === GROUP_ID
    ? allIndicators.filter((i) => i.group_applicable)
    : allIndicators.filter((i) => links.some((link) => link.department_id === depId && link.indicator_id === i.indicator_id));
  const map = new Map(values.filter((v) => v.department_id === depId).map((v) => [v.indicator_id, camelValue(v)]));
  const mapped = new Map(allIndicators.map((i) => [i.indicator_id, camelIndicator(i)]));
  const result = applicable.filter((raw) => isScheduledThisMonth(raw.cadence, month)).map((raw) => {
    const i = mapped.get(raw.indicator_id)!;
    const v: any = map.get(i.indicatorId) ?? {};
    return {
      ...i, numerator: v.numerator ?? "", denominator: v.denominator ?? "",
      calculatedValue: v.calculatedValue ?? "", note: v.note ?? "", updatedAt: v.updatedAt ?? "",
      isAutoDerived: false, sourceCoverage: "",
    };
  });
  if (depId === GROUP_ID) {
    for (const record of result) {
      const applicableLinks = links.filter((link) => link.indicator_id === record.indicatorId);
      const derived = deriveGroupValue(record, applicableLinks, values, monthKey);
      if (!derived) continue;
      record.isAutoDerived = true;
      record.numerator = derived.numerator;
      record.denominator = derived.denominator;
      record.calculatedValue = derived.calculatedValue;
      record.sourceCoverage = derived.sourceCoverage;
      record.waitingForSources = derived.status === "waiting" || derived.status === "review";
      record.sourceStatus = derived.status;
      record.note = derived.status === "waiting"
        ? `รอข้อมูลจากหน่วยงาน (${derived.sourceCoverage})`
        : derived.status === "review"
        ? `ตรวจสอบเกณฑ์/ตัวหารต้นทาง (${derived.sourceCoverage})`
        : `คำนวณจากข้อมูลครบ ${derived.sourceCoverage} หน่วยงาน`;
    }
  }
  return result;
}

function optionalNumber(value: unknown, label: string): number | "" {
  if (value === "" || value === null || typeof value === "undefined") return "";
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new Error(`${label} ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป`);
  return number;
}

async function saveMonthlyEntries(token: string, payload: any) {
  const user = await authenticated(token);
  const year = validYear(payload?.fiscalYear), month = validMonth(payload?.monthIndex);
  const departmentId = await permittedDepartment(user, payload?.departmentId);
  if (!Array.isArray(payload?.entries)) throw new Error("รูปแบบข้อมูลไม่ถูกต้อง");
  const allowed = new Map((await getMonthlyEntries(token, year, month, departmentId)).map((entry: any) => [entry.indicatorId, entry]));
  const monthKey = monthList(year)[month].key;
  const current = await rows<any>("monthly_values", (q) => q.eq("fiscal_year", year).eq("month_key", monthKey).eq("department_id", departmentId));
  const currentById = new Map(current.map((row) => [row.indicator_id, row]));
  const values: any[] = [], audits: any[] = [];
  for (const entry of payload.entries) {
    const indicator: any = allowed.get(entry.indicatorId);
    if (!indicator) throw new Error(`ไม่มีสิทธิ์บันทึก ${entry.indicatorId}`);
    if (departmentId === GROUP_ID && indicator.isAutoDerived) throw new Error(`${indicator.indicatorId} ระบบคำนวณจากข้อมูลหน่วยงานต้นทาง ไม่ต้องบันทึกซ้ำ`);
    const numerator = optionalNumber(entry.numerator, "ตัวตั้ง"), denominator = optionalNumber(entry.denominator, "ตัวหาร");
    const isCount = indicator.resultType === "COUNT";
    const note = String(entry.note || "");
    if (numerator === "" && denominator === "" && !note.trim()) continue;
    if (numerator === "" || (!isCount && denominator === "")) throw new Error(`${indicator.indicatorId} กรุณากรอก${numerator === "" ? "ตัวตั้ง" : "ตัวหาร"}`);
    const zeroZero = Number(numerator) === 0 && Number(denominator) === 0;
    if (!isCount && Number(denominator) === 0 && !zeroZero) throw new Error(`${indicator.indicatorId} ตัวหารต้องมากกว่า 0 หรือบันทึกเป็น 0/0 เมื่อไม่มีข้อมูล`);
    if (["NQA-001", "NQA-002"].includes(indicator.indicatorId)) {
      const items = parseIndicatorSubitems(note);
      if (!(zeroZero && (!items || items.length === 0))) {
        if (!items || items.some((item: any) => !String(item.name ?? "").trim())) throw new Error(`${indicator.indicatorId} ต้องมีชื่อรายการครบก่อนบันทึก`);
        if (!Number.isInteger(Number(numerator)) || !Number.isInteger(Number(denominator)) || Number(numerator) > Number(denominator) || Number(denominator) !== items.length) {
          throw new Error(`${indicator.indicatorId} ตัวตั้งต้องเป็นจำนวนรายการที่ผ่าน และตัวหารต้องเท่ากับจำนวนรายการที่เพิ่ม`);
        }
      }
    }
    const calculatedValue = isCount ? Number(numerator) : Number(denominator) ? Number(numerator) / Number(denominator) * indicatorMultiplier(indicator) : null;
    const key = [year, monthKey, departmentId, indicator.indicatorId].join("|");
    const updatedAt = new Date().toISOString();
    const existing = currentById.get(indicator.indicatorId);
    const next = {
      record_key: key, fiscal_year: year, month_key: monthKey, month_index: month,
      department_id: departmentId, indicator_id: indicator.indicatorId,
      numerator, denominator: isCount ? null : denominator, calculated_value: calculatedValue,
      note, updated_by: user.name, updated_at: updatedAt,
    };
    values.push(next);
    audits.push({
      actor: user.name, department_id: departmentId, fiscal_year: year, month_key: monthKey,
      indicator_id: indicator.indicatorId, action: existing ? "UPDATE" : "INSERT",
      old_value: existing ? {
        numerator: existing.numerator, denominator: existing.denominator,
        calculated_value: existing.calculated_value, note: existing.note,
      } : null,
      new_value: { numerator, denominator: isCount ? "" : denominator, calculatedValue, note },
      timestamp: updatedAt,
    });
  }
  if (values.length) {
    const { error: saveError } = await db.from("monthly_values").upsert(values, {
      onConflict: "fiscal_year,month_key,department_id,indicator_id",
    });
    if (saveError) throw saveError;
    const { error: auditError } = await db.from("audit_log").insert(audits);
    if (auditError) throw auditError;
  }
  return { ok: true, saved: values.length };
}

async function getReport(token: string, fiscalYear: unknown, scope = "unit", departmentId?: string) {
  const user = await authenticated(token), year = validYear(fiscalYear);
  let mode = scope || "unit";
  let depId = departmentId || user.departmentId;
  if (user.type !== "GROUP") { mode = "unit"; depId = user.departmentId; }
  if (mode !== "ipd") depId = await permittedDepartment(user, depId);
  if (depId === GROUP_ID) await refreshNqa009Group(token, year, -1);
  const [allIndicators, links, allValues, departments] = await Promise.all([
    rows<any>("indicators", (q) => q.eq("active", true)),
    rows<any>("indicator_departments", (q) => q.eq("active", true)),
    rows<any>("monthly_values", (q) => q.eq("fiscal_year", year)),
    rows<any>("departments", (q) => q.eq("active", true)),
  ]);
  const indicators = allIndicators.map(camelIndicator);
  const selected = mode === "ipd"
    ? indicators.filter((i) => links.some((link) => link.indicator_id === i.indicatorId && IPD_IDS.includes(link.department_id)))
    : mode === "all" && depId === GROUP_ID
    ? indicators.filter((i) => i.groupApplicable || links.some((link) => link.indicator_id === i.indicatorId && link.department_id !== GROUP_ID))
    : depId === GROUP_ID
    ? indicators.filter((i) => i.groupApplicable)
    : indicators.filter((i) => links.some((link) => link.department_id === depId && link.indicator_id === i.indicatorId));
  selected.sort((a, b) => a.indicatorId.localeCompare(b.indicatorId, "en", { numeric: true }));
  const months = monthList(year);
  const reportRows = selected.map((indicator) => {
    const relevant = mode === "ipd"
      ? links.filter((link) => link.indicator_id === indicator.indicatorId && IPD_IDS.includes(link.department_id))
      : mode === "all" && depId === GROUP_ID
      ? links.filter((link) => link.indicator_id === indicator.indicatorId && link.department_id !== GROUP_ID)
      : [];
    const monthly = months.map((month) => {
      if (mode === "all" && depId === GROUP_ID) {
        if (indicator.groupApplicable) {
          const derived = deriveGroupValue(indicator, relevant, allValues, month.key);
          if (derived) return { ...derived };
          const groupValue = allValues.find((row) => row.department_id === GROUP_ID && row.indicator_id === indicator.indicatorId && row.month_key === month.key);
          if (groupValue) return { value: groupValue.calculated_value == null ? null : Number(groupValue.calculated_value), numerator: Number(groupValue.numerator), denominator: Number(groupValue.denominator), status: groupValue.calculated_value == null ? (groupValue.numerator != null && groupValue.denominator != null ? "reported_no_result" : "empty") : "reported" };
        }
        if (!indicator.groupApplicable && relevant.length) {
          const values = allValues.filter((row) => row.month_key === month.key && row.indicator_id === indicator.indicatorId && relevant.some((link) => link.department_id === row.department_id));
          if (!values.length || indicator.mappingStatus !== "VERIFIED") return values.length ? { value: null, status: "review" } : null;
          if (values.length < relevant.length) return { value: null, status: "partial", coverage: values.length, total: relevant.length };
          if (indicator.resultType === "COUNT") return { value: values.reduce((sum, row) => sum + Number(row.numerator || 0), 0), status: "reported", coverage: values.length, total: relevant.length };
          const numerator = values.reduce((sum, row) => sum + Number(row.numerator || 0), 0), denominator = values.reduce((sum, row) => sum + Number(row.denominator || 0), 0);
          return denominator ? { value: numerator / denominator * indicatorMultiplier(indicator), numerator, denominator, status: "reported", coverage: values.length, total: relevant.length } : { value: null, status: "review" };
        }
      }
      if (mode !== "ipd") {
        if (depId === GROUP_ID) {
          const derived = deriveGroupValue(indicator, links.filter((link) => link.indicator_id === indicator.indicatorId), allValues, month.key);
          if (derived) return { ...derived };
        }
        const value = allValues.find((row) => row.department_id === depId && row.indicator_id === indicator.indicatorId && row.month_key === month.key);
        return value ? {
          value: value.calculated_value == null ? null : Number(value.calculated_value),
          numerator: Number(value.numerator), denominator: Number(value.denominator),
          status: value.calculated_value == null ? (value.numerator != null && value.denominator != null ? "reported_no_result" : "empty") : "reported",
        } : null;
      }
      const values = allValues.filter((row) => row.month_key === month.key && row.indicator_id === indicator.indicatorId && relevant.some((link) => link.department_id === row.department_id));
      if (!values.length || indicator.mappingStatus !== "VERIFIED") return null;
      if (indicator.resultType === "COUNT") return {
        value: values.reduce((sum, row) => sum + Number(row.numerator || 0), 0),
        status: values.length === relevant.length ? "reported" : "partial", coverage: values.length, total: relevant.length,
      };
      const numerator = values.reduce((sum, row) => sum + Number(row.numerator || 0), 0);
      const denominator = values.reduce((sum, row) => sum + Number(row.denominator || 0), 0);
      return denominator ? {
        value: numerator / denominator * indicatorMultiplier(indicator), numerator, denominator,
        status: values.length === relevant.length ? "reported" : "partial", coverage: values.length, total: relevant.length,
      } : null;
    });
    const present = monthly.filter((value: any) => value && value.value !== null && typeof value.value !== "undefined") as any[];
    let total: number | "" = "";
    if (indicator.resultType === "COUNT") total = present.reduce((sum, value) => sum + value.value, 0);
    else if (present.length && indicator.mappingStatus === "VERIFIED" && indicator.resultType !== "DIRECT") {
      const numerator = present.reduce((sum, value) => sum + Number(value.numerator || 0), 0);
      const denominator = present.reduce((sum, value) => sum + Number(value.denominator || 0), 0);
      total = denominator ? numerator / denominator * indicatorMultiplier(indicator) : "";
    } else if (present.length) total = present[present.length - 1].value;
    return {
      indicatorId: indicator.indicatorId, name: indicator.name, target: indicator.target,
      cadence: indicator.cadence, sourceNumber: indicator.sourceNumber,
      resultType: indicator.resultType, mappingStatus: indicator.mappingStatus, months: monthly,
      total, sourceCount: relevant.length,
    };
  });
  const departmentNames = new Map(departments.map((department) => [department.department_id, department.name]));
  const detailDepartments = mode === "ipd"
    ? new Set(IPD_IDS)
    : mode === "all" && depId === GROUP_ID
    ? new Set(links.filter((link) => ["NQA-001", "NQA-002"].includes(link.indicator_id) && link.department_id !== GROUP_ID).map((link) => link.department_id).concat(indicators.some((indicator) => indicator.groupApplicable && ["NQA-001", "NQA-002"].includes(indicator.indicatorId)) ? [GROUP_ID] : []))
    : depId === GROUP_ID
    ? new Set(links.filter((link) => ["NQA-001", "NQA-002"].includes(link.indicator_id)).map((link) => link.department_id))
    : new Set([depId]);
  const details = allValues.flatMap((row) => {
    if (!["NQA-001", "NQA-002"].includes(row.indicator_id) || !detailDepartments.has(row.department_id)) return [];
    const items = parseIndicatorSubitems(row.note);
    return items?.length ? [{
      indicatorId: row.indicator_id, monthIndex: Number(row.month_index), monthKey: row.month_key,
      departmentId: row.department_id, departmentName: departmentNames.get(row.department_id) ?? row.department_id, items,
    }] : [];
  });
  return { fiscalYear: year, scope: mode, departmentId: depId, months, rows: reportRows, details };
}

async function exportReport(token: string, fiscalYear: unknown, scope?: string, departmentId?: string) {
  const report = await getReport(token, fiscalYear, scope, departmentId);
  const year = validYear(fiscalYear);
  const currentParts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit" }).formatToParts(new Date());
  const currentYear = Number(currentParts.find((part) => part.type === "year")?.value);
  const currentMonth = Number(currentParts.find((part) => part.type === "month")?.value);
  const monthCell = (row: any, value: any, monthIndex: number) => {
    if (value && value.value !== null && typeof value.value !== "undefined" && !["waiting", "partial", "empty", "review"].includes(value.status)) return value.value;
    if (!isScheduledThisMonth(row.cadence, monthIndex)) return "";
    const calendarMonth = (monthIndex + 9) % 12 + 1;
    const calendarYear = year - 544 + (monthIndex >= 3 ? 1 : 0);
    if (calendarYear * 12 + calendarMonth > currentYear * 12 + currentMonth) return "รอถึงรอบ";
    return value?.status === "review" ? "ตรวจสอบสูตร" : `ยังไม่บันทึก · ${report.months[monthIndex]?.label ?? ""}`;
  };
  const data = [
    ["รหัสตัวชี้วัด", "ชื่อตัวชี้วัด", "เกณฑ์", ...report.months.map((month) => month.label), "รวม / สรุป", "สถานะสูตร"],
    ...report.rows.map((row: any) => [row.indicatorId, row.name, row.target ?? "", ...row.months.map((month: any, monthIndex: number) => monthCell(row, month, monthIndex)), row.total, row.mappingStatus]),
  ];
  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.aoa_to_sheet(data);
  worksheet["!freeze"] = { xSplit: 3, ySplit: 1 };
  worksheet["!cols"] = [{ wch: 16 }, { wch: 55 }, { wch: 20 }, ...Array(12).fill({ wch: 12 }), { wch: 18 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(workbook, worksheet, "NQA Report");
  if (report.details?.length) {
    const detailData = [
      ["เดือน", "หน่วยงาน", "รหัสตัวชี้วัด", "รายการ"],
      ...report.details.flatMap((group: any) => group.items.map((item: any) => [
        report.months[group.monthIndex]?.label ?? group.monthKey, group.departmentName, group.indicatorId, item.name ?? "",
      ])),
    ];
    const detailSheet = XLSX.utils.aoa_to_sheet(detailData);
    detailSheet["!freeze"] = { xSplit: 3, ySplit: 1 };
    detailSheet["!cols"] = [{ wch: 12 }, { wch: 26 }, { wch: 18 }, { wch: 60 }];
    XLSX.utils.book_append_sheet(workbook, detailSheet, "รายการวิสัยทัศน์-โครงการ");
  }
  const base64 = XLSX.write(workbook, { type: "base64", bookType: "xlsx" });
  return {
    fileName: `NQA_${report.fiscalYear}_${report.scope}.xlsx`,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    base64,
  };
}

async function dispatch(action: string, args: any[], request: Request) {
  if (action === "login") return await login(String(args[0] ?? ""), String(args[1] ?? ""), request);
  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") || "";
  if (action === "logout") {
    const hash = await sha256(token);
    await db.from("app_sessions").delete().eq("token_hash", hash);
    return true;
  }
  switch (action) {
    case "getBootstrap": return await getBootstrap(token);
    case "getIndicators": return await getIndicators(token, args[1], args[2], args[3]);
    case "updateIndicator": return await updateIndicator(token, args[1], args[2]);
    case "getMonthlyEntries": return await getMonthlyEntries(token, args[1], args[2], args[3], args[4]);
    case "saveMonthlyEntries": return await saveMonthlyEntries(token, args[1]);
    case "getStaffCosts": return await getStaffCosts(token, args[1], args[2]);
    case "saveStaffCost": return await saveStaffCost(token, args[1]);
    case "getStaffCostSummary": return await getStaffCostSummary(token, args[1], args[2], args[3]);
    case "getStaffCostYearSummary": return await getStaffCostYearSummary(token, args[1], args[2], args[3]);
    case "getReport": return await getReport(token, args[1], args[2], args[3]);
    case "exportReport": return await exportReport(token, args[1], args[2], args[3]);
    default: throw new Error("ไม่รองรับคำสั่งนี้");
  }
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const origin = request.headers.get("Origin");
  if (origin && origin !== "https://itnurse-swdcph.github.io" && origin !== "http://127.0.0.1:8765" && origin !== "http://localhost:8765") {
    return json({ error: "Origin not allowed" }, 403);
  }
  try {
    const body = await request.json();
    const result = await dispatch(String(body?.action ?? ""), Array.isArray(body?.args) ? body.args : [], request);
    return json({ result });
  } catch (error) {
    const message = messageOf(error);
    const status = /เซสชันหมดอายุ|รหัสผ่านไม่ถูกต้อง|พยายามเข้าสู่ระบบหลายครั้ง|ไม่มีสิทธิ์/.test(message) ? 401 : 400;
    return json({ error: message }, status);
  }
});
