-- GMCA setup: run this ONCE in Supabase > SQL Editor > New query > Run.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text unique not null check (name ~ '^[A-Za-z0-9_]{3,16}$'),
  kills int not null default 0,
  deaths int not null default 0,
  xp int not null default 0,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles readable" on public.profiles;
create policy "profiles readable" on public.profiles for select using (true);

drop policy if exists "profiles insert own" on public.profiles;
create policy "profiles insert own" on public.profiles for insert with check (auth.uid() = id);
-- No update policy on purpose: stats can only change through add_stats below, which caps each call.

create or replace function public.add_stats(k int, d int, x int)
returns void language sql security definer set search_path = public as $$
  update public.profiles
     set kills  = kills  + least(greatest(k, 0), 5),
         deaths = deaths + least(greatest(d, 0), 5),
         xp     = xp     + least(greatest(x, 0), 500)
   where id = auth.uid();
$$;
revoke all on function public.add_stats(int, int, int) from public, anon;
grant execute on function public.add_stats(int, int, int) to authenticated;
