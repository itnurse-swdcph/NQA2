create table if not exists public.staff_cost_entries (
  id uuid primary key default gen_random_uuid(),
  fiscal_year integer not null,
  month_key text not null,
  month_index smallint not null check (month_index between 0 and 11),
  department_id text not null references public.departments(department_id),
  personnel_id uuid not null,
  personnel_name text not null,
  ot_1h numeric(14,2) not null check (ot_1h >= 0),
  ot_2h numeric(14,2) not null check (ot_2h >= 0),
  ot_4h numeric(14,2) not null check (ot_4h >= 0),
  ot_8h numeric(14,2) not null check (ot_8h >= 0),
  ot_rate_2 numeric(14,2) not null check (ot_rate_2 >= 0),
  refer_duty numeric(14,2) not null check (refer_duty >= 0),
  evening_night_shift numeric(14,2) not null check (evening_night_shift >= 0),
  daily_wage numeric(14,2) not null check (daily_wage >= 0),
  pts numeric(14,2) not null check (pts >= 0),
  p4p numeric(14,2) not null check (p4p >= 0),
  medical_reimbursement numeric(14,2) not null check (medical_reimbursement >= 0),
  training_education numeric(14,2) not null check (training_education >= 0),
  updated_by text not null,
  updated_at timestamptz not null default now(),
  unique (fiscal_year, month_key, department_id, personnel_id)
);

create index if not exists staff_cost_entries_period_department_idx
  on public.staff_cost_entries (fiscal_year, month_key, department_id);

alter table public.staff_cost_entries enable row level security;
revoke all on public.staff_cost_entries from anon, authenticated;
grant all on public.staff_cost_entries to service_role;

update public.indicators
set cadence = 'รายเดือน',
    applicable_unit_count = 24,
    source_unit_list = 'หน่วยงานบริการพยาบาล 24 หน่วยงาน · ข้อมูลบุคลากรเชื่อมจากระบบ HR',
    numerator_definition = 'จำนวนหน่วยงานบริการพยาบาลที่บันทึกค่าใช้จ่ายบุคลากรครบทุกคนในหน่วยงาน',
    denominator_definition = 'จำนวนหน่วยงานบริการพยาบาลทั้งหมด 24 หน่วยงาน',
    result_type = 'PERCENT',
    multiplier = 100,
    aggregation_rule = 'COUNT_PASSING_UNITS',
    mapping_status = 'VERIFIED',
    updated_at = now()
where indicator_id = 'NQA-009';

insert into public.indicator_departments
  (indicator_id, department_id, department_name, source_sheet, active, is_ipd)
select 'NQA-009', d.department_id, d.name, 'staff_cost_entries', true, d.type = 'IPD'
from public.departments d
where d.active = true and d.type <> 'GROUP'
on conflict (indicator_id, department_id) do update
set department_name = excluded.department_name,
    source_sheet = excluded.source_sheet,
    active = true,
    is_ipd = excluded.is_ipd;
