-- PELO משימות: להריץ פעם אחת ב-Supabase > SQL Editor.

create table if not exists public.tasks (
  id          uuid primary key default gen_random_uuid(),
  owner       text not null,                       -- ישי / שחר / גל
  title       text not null check (length(title) between 1 and 300),
  status      smallint not null default 0 check (status between 0 and 2), -- 0 חדש, 1 בעבודה, 2 בוצע
  due         date,
  created_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists tasks_owner_idx on public.tasks (owner);

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

drop trigger if exists tasks_touch on public.tasks;
create trigger tasks_touch before update on public.tasks
for each row execute function public.touch_updated_at();

-- רק מי שנכנס עם קוד הצוות (משתמש מחובר) יכול לקרוא ולכתוב.
alter table public.tasks enable row level security;

drop policy if exists "team read"   on public.tasks;
drop policy if exists "team write"  on public.tasks;
create policy "team read"  on public.tasks for select to authenticated using (true);
create policy "team write" on public.tasks for all    to authenticated using (true) with check (true);

-- עדכון חי בין הטלפונים.
alter publication supabase_realtime add table public.tasks;

-- 30.11: נוספו members (משתמש לכל שותף), finance (הכנסות/הוצאות), push_subs ופונקציית push (Edge Function) עם טריגר על tasks.
-- הסכמה המלאה נמצאת ב-Supabase (migrations: create_tasks, members_finance_push).
