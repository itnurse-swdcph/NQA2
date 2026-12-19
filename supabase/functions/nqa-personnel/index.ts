import { createClient } from "npm:@supabase/supabase-js@2.95.0";

const DB_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const NQA_API_URL = "https://fjmgspmxsgdlyxubefju.supabase.co/functions/v1/nqa-api";
const NQA_PUBLIC_KEY = "sb_publishable_hyTVNPH2oExOh50AGWHqLw_iBfJvfXz";
const db = createClient(DB_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin",
};

type Mapping = { unit: string; subUnit?: string; excludeSubUnit?: string; includeSubUnits?: string[]; sharedScopeId?: string };
const MAPPINGS: Record<string, Mapping> = {
  ipd_pediatrics: { unit: "งานการพยาบาลผู้ป่วยในกุมารเวชกรรม" },
  ipd_med_female: { unit: "งานการพยาบาลผู้ป่วยในอายุรกรรมหญิง" },
  ipd_med_male: { unit: "งานการพยาบาลผู้ป่วยในอายุรกรรมชาย" },
  ipd_parichat: { unit: "งานการพยาบาลผู้ป่วยในพิเศษปาริฉัตร" },
  ipd_monk: { unit: "งานการพยาบาลผู้ป่วยในสงฆ์อาพาธ" },
  ipd_stroke: { unit: "งานการพยาบาลผู้ป่วยในหลอดเลือดสมอง" },
  ipd_puangchompoo: { unit: "งานการพยาบาลผู้ป่วยในพิเศษพวงชมพู" },
  ipd_obgyn: { unit: "งานการพยาบาลผู้ป่วยในสูติ-นรีเวช" },
  ipd_surgery: { unit: "งานการพยาบาลผู้ป่วยในศัลยกรรม" },
  ipd_orthopedics: { unit: "งานการพยาบาลผู้ป่วยในออร์โธปิดิกส์" },
  ipd_rakjai: { unit: "งานการพยาบาลผู้ป่วยในจิตเวช" },
  ipd_chemotherapy: { unit: "งานการพยาบาลเคมีบำบัด" },
  unit_ic: { unit: "งานการพยาบาลด้านการควบคุมและป้องกันการติดเชื้อ" },
  unit_endoscopy: { unit: "งานการพยาบาลตรวจด้วยการส่องกล้อง" },
  unit_hd: { unit: "งานการพยาบาลไตเทียม", sharedScopeId: "unit_hd" },
  unit_capd: { unit: "งานการพยาบาลไตเทียม", sharedScopeId: "unit_hd" },
  unit_lr: { unit: "งานการพยาบาลผู้คลอด" },
  unit_anc: { unit: "งานการพยาบาลผู้ป่วยนอก", subUnit: "คลินิกฝากครรภ์" },
  unit_opd: { unit: "งานการพยาบาลผู้ป่วยนอก", excludeSubUnit: "คลินิกฝากครรภ์" },
  unit_icu: { unit: "งานการพยาบาลผู้ป่วยหนัก" },
  unit_nicu: { unit: "งานพยาบาลทารกแรกเกิดระยะวิกฤตและทารกป่วย" },
  unit_or: { unit: "งานการพยาบาลผู้ป่วยห้องผ่าตัด" },
  unit_anesthesia: { unit: "งานการพยาบาลวิสัญญี" },
  unit_er: { unit: "งานการพยาบาลผู้ป่วยอุบัติเหตุและฉุกเฉิน", includeSubUnits: ["", "งานการพยาบาลผู้ป่วยอุบัติเหตุและฉุกเฉิน"] },
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });
}

async function nqaUser(token: string) {
  if (!token) throw new Error("กรุณาเข้าสู่ระบบ NQA ใหม่");
  const response = await fetch(NQA_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "apikey": NQA_PUBLIC_KEY, "Authorization": `Bearer ${token}` },
    body: JSON.stringify({ action: "getBootstrap", args: [token] }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.error || !payload.result?.user) throw new Error("เซสชัน NQA หมดอายุ กรุณาเข้าสู่ระบบใหม่");
  return payload.result.user as { role: "group" | "unit"; departmentId: string };
}

function applies(row: any, mapping: Mapping) {
  if (row.unit !== mapping.unit) return false;
  if (mapping.subUnit) return String(row.sub_unit ?? "").trim() === mapping.subUnit;
  if (mapping.includeSubUnits) return mapping.includeSubUnits.includes(String(row.sub_unit ?? "").trim());
  if (mapping.excludeSubUnit && String(row.sub_unit ?? "").trim() === mapping.excludeSubUnit) return false;
  return true;
}

async function activeRoster() {
  const { data, error } = await db.from("personnel")
    .select("id,prefix,name,unit,sub_unit")
    .eq("status", "active");
  if (error) throw error;
  return data ?? [];
}

function getRosterFor(departmentId: string, all: any[]) {
  const mapping = MAPPINGS[departmentId];
  if (!mapping) return { departmentId, mapped: false, sharedScopeId: departmentId, count: 0, staff: [] };
  const staff = all.filter((row) => applies(row, mapping)).map((row) => ({
    id: row.id,
    displayName: [row.prefix, row.name].filter((v) => String(v ?? "").trim()).join(" ").trim(),
  })).sort((a, b) => a.displayName.localeCompare(b.displayName, "th"));
  return {
    departmentId,
    mapped: true,
    sharedScopeId: mapping.sharedScopeId ?? departmentId,
    count: staff.length,
    staff,
  };
}

async function run(req: Request) {
  const body = await req.json();
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") || "";
  const user = await nqaUser(token);
  const action = String(body?.action ?? "");
  if (action === "roster") {
    if (user.role !== "unit") throw new Error("สิทธิ์กลุ่มการพยาบาลไม่สามารถดูข้อมูลรายบุคคลได้");
    const departmentId = user.departmentId;
    const all = await activeRoster();
    return getRosterFor(departmentId, all);
  }
  if (action === "summary") {
    if (user.role !== "group") throw new Error("เฉพาะกลุ่มการพยาบาลที่ดูยอดรวมได้");
    const all = await activeRoster();
    const summaries = Object.keys(MAPPINGS).map((departmentId) => {
      const { staff, ...summary } = getRosterFor(departmentId, all);
      return summary;
    });
    return { departments: summaries };
  }
  throw new Error("ไม่รองรับคำสั่งนี้");
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const origin = request.headers.get("Origin");
  if (origin && !["https://itnurse-swdcph.github.io", "http://127.0.0.1:8765", "http://localhost:8765"].includes(origin)) return json({ error: "Origin not allowed" }, 403);
  try {
    return json({ result: await run(request) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error ?? "เกิดข้อผิดพลาด");
    return json({ error: message }, /สิทธิ์|เซสชัน/.test(message) ? 401 : 400);
  }
});
