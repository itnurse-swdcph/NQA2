create table if not exists public.config (
  key text primary key,
  value text not null
);

create table if not exists public.departments (
  department_id text primary key,
  name text not null,
  type text not null check (type in ('IPD', 'OTHER', 'GROUP')),
  active boolean not null default true,
  source_sheet text,
  created_at timestamptz not null default now()
);

create table if not exists public.indicators (
  indicator_id text primary key,
  source_number integer,
  dimension text,
  name text not null,
  target text,
  cadence text,
  applicable_unit_count integer,
  source_unit_list text,
  source_note text,
  group_applicable boolean not null default false,
  result_type text not null check (result_type in ('PERCENT', 'RATIO', 'COUNT', 'DIRECT')),
  multiplier numeric not null default 1,
  numerator_definition text,
  denominator_definition text,
  aggregation_rule text,
  mapping_status text not null default 'REVIEW_FORMULA',
  mapping_confidence numeric not null default 0,
  formula_source_sheet text,
  formula_source_name text,
  formula_candidate_name text,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.indicator_departments (
  indicator_id text not null references public.indicators(indicator_id) on delete cascade,
  department_id text not null references public.departments(department_id) on delete cascade,
  department_name text not null,
  source_sheet text,
  active boolean not null default true,
  is_ipd boolean not null default false,
  primary key (indicator_id, department_id)
);

create index if not exists indicator_departments_department_active_idx
  on public.indicator_departments (department_id, active, indicator_id);
create index if not exists indicator_departments_ipd_idx
  on public.indicator_departments (indicator_id, department_id) where is_ipd and active;

create table if not exists public.aggregation_rules (
  indicator_id text primary key references public.indicators(indicator_id) on delete cascade,
  rule text,
  mapping_status text not null,
  source text
);

create table if not exists public.monthly_values (
  record_key text primary key,
  fiscal_year integer not null check (fiscal_year between 2560 and 2600),
  month_key text not null check (month_key ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  month_index smallint not null check (month_index between 0 and 11),
  department_id text not null references public.departments(department_id),
  indicator_id text not null references public.indicators(indicator_id),
  numerator numeric check (numerator is null or numerator >= 0),
  denominator numeric check (denominator is null or denominator >= 0),
  calculated_value numeric check (calculated_value is null or calculated_value >= 0),
  note text not null default '',
  updated_by text not null,
  updated_at timestamptz not null default now(),
  unique (fiscal_year, month_key, department_id, indicator_id)
);

create index if not exists monthly_values_fiscal_period_idx
  on public.monthly_values (fiscal_year, month_key, department_id, indicator_id);
create index if not exists monthly_values_department_period_idx
  on public.monthly_values (department_id, fiscal_year, month_key);

create table if not exists public.audit_log (
  event_id uuid primary key default gen_random_uuid(),
  timestamp timestamptz not null default now(),
  actor text not null,
  department_id text not null references public.departments(department_id),
  fiscal_year integer not null,
  month_key text not null,
  indicator_id text not null references public.indicators(indicator_id),
  action text not null check (action in ('INSERT', 'UPDATE')),
  old_value jsonb,
  new_value jsonb not null
);

create index if not exists audit_log_department_time_idx
  on public.audit_log (department_id, timestamp desc);
create index if not exists audit_log_indicator_period_idx
  on public.audit_log (indicator_id, fiscal_year, month_key);

create table if not exists public.app_sessions (
  token_hash text primary key,
  department_id text not null references public.departments(department_id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists app_sessions_expiry_idx on public.app_sessions (expires_at);

create table if not exists public.login_attempts (
  client_key_hash text not null,
  attempted_at timestamptz not null default now()
);
create index if not exists login_attempts_client_time_idx
  on public.login_attempts (client_key_hash, attempted_at desc);

insert into public.config (key, value) values
  ('schema_version', '1.0'),
  ('hospital', 'โรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน'),
  ('timezone', 'Asia/Bangkok'),
  ('default_fiscal_year', '2570')
on conflict (key) do nothing;

-- The static GitHub Pages client never accesses tables directly. Only the
-- authenticated-by-Edge-Function service role may use these tables.
alter table public.config enable row level security;
alter table public.departments enable row level security;
alter table public.indicators enable row level security;
alter table public.indicator_departments enable row level security;
alter table public.aggregation_rules enable row level security;
alter table public.monthly_values enable row level security;
alter table public.audit_log enable row level security;
alter table public.app_sessions enable row level security;
alter table public.login_attempts enable row level security;

revoke all on public.config, public.departments, public.indicators,
  public.indicator_departments, public.aggregation_rules, public.monthly_values,
  public.audit_log, public.app_sessions, public.login_attempts
  from anon, authenticated;
grant all on public.config, public.departments, public.indicators,
  public.indicator_departments, public.aggregation_rules, public.monthly_values,
  public.audit_log, public.app_sessions, public.login_attempts
  to service_role;
