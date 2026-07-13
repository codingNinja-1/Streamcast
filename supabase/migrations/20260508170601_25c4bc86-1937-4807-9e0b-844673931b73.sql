
-- Extensions
create extension if not exists citext;

-- Enums
create type public.app_role as enum ('admin', 'host', 'attendee');
create type public.webinar_status as enum ('draft','scheduled','live','ended','canceled');
create type public.webinar_kind as enum ('live','automated','hybrid');

-- Profiles
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

create policy "profiles are viewable by everyone"
  on public.profiles for select using (true);
create policy "users can insert own profile"
  on public.profiles for insert with check (auth.uid() = id);
create policy "users can update own profile"
  on public.profiles for update using (auth.uid() = id);

-- Auto-create profile on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email,'@',1)));
  -- Default role: host (so people can create webinars)
  insert into public.user_roles (user_id, role) values (new.id, 'host');
  return new;
end;
$$;

-- User roles (separate table — security best practice)
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  unique(user_id, role)
);
alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = _user_id and role = _role
  )
$$;

create policy "users can view own roles"
  on public.user_roles for select using (auth.uid() = user_id);

-- Trigger after profiles + user_roles exist
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Webinars
create table public.webinars (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references auth.users on delete cascade,
  title text not null,
  slug text not null unique,
  description text,
  cover_url text,
  kind public.webinar_kind not null default 'live',
  status public.webinar_status not null default 'draft',
  scheduled_at timestamptz not null,
  duration_min int not null default 60,
  livekit_room text,
  recording_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.webinars enable row level security;

create policy "anyone can view non-draft webinars"
  on public.webinars for select using (status <> 'draft' or auth.uid() = host_id);
create policy "hosts can insert own webinars"
  on public.webinars for insert with check (auth.uid() = host_id);
create policy "hosts can update own webinars"
  on public.webinars for update using (auth.uid() = host_id);
create policy "hosts can delete own webinars"
  on public.webinars for delete using (auth.uid() = host_id);

create index idx_webinars_host on public.webinars(host_id);
create index idx_webinars_scheduled on public.webinars(scheduled_at);

-- Presenters
create table public.presenters (
  webinar_id uuid not null references public.webinars on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null default 'co-host',
  primary key (webinar_id, user_id)
);
alter table public.presenters enable row level security;

create policy "presenters readable to host or self"
  on public.presenters for select using (
    auth.uid() = user_id or
    exists (select 1 from public.webinars w where w.id = webinar_id and w.host_id = auth.uid())
  );
create policy "host manages presenters"
  on public.presenters for all using (
    exists (select 1 from public.webinars w where w.id = webinar_id and w.host_id = auth.uid())
  );

-- Registrations (public can register; we authorize by join_token client-side)
create table public.registrations (
  id uuid primary key default gen_random_uuid(),
  webinar_id uuid not null references public.webinars on delete cascade,
  email citext not null,
  name text,
  user_id uuid references auth.users on delete set null,
  join_token text not null unique default encode(gen_random_bytes(18), 'hex'),
  registered_at timestamptz not null default now(),
  unique(webinar_id, email)
);
alter table public.registrations enable row level security;

create policy "anyone can register for non-draft webinars"
  on public.registrations for insert with check (
    exists (select 1 from public.webinars w where w.id = webinar_id and w.status <> 'draft')
  );
create policy "host can read registrations"
  on public.registrations for select using (
    exists (select 1 from public.webinars w where w.id = webinar_id and w.host_id = auth.uid())
  );

create index idx_registrations_webinar on public.registrations(webinar_id);

-- Attendance
create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registrations on delete cascade,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  watch_seconds int not null default 0
);
alter table public.attendance enable row level security;
create policy "host reads attendance"
  on public.attendance for select using (
    exists (
      select 1 from public.registrations r
      join public.webinars w on w.id = r.webinar_id
      where r.id = registration_id and w.host_id = auth.uid()
    )
  );

-- Chat
create table public.chat_messages (
  id bigserial primary key,
  webinar_id uuid not null references public.webinars on delete cascade,
  user_id uuid references auth.users on delete set null,
  display_name text not null,
  body text not null,
  created_at timestamptz not null default now()
);
alter table public.chat_messages enable row level security;

create policy "anyone can read chat for non-draft webinar"
  on public.chat_messages for select using (
    exists (select 1 from public.webinars w where w.id = webinar_id and w.status <> 'draft')
  );
create policy "anyone can post chat for non-draft webinar"
  on public.chat_messages for insert with check (
    exists (select 1 from public.webinars w where w.id = webinar_id and w.status <> 'draft')
  );

create index idx_chat_webinar_time on public.chat_messages(webinar_id, created_at);

-- Polls
create table public.polls (
  id uuid primary key default gen_random_uuid(),
  webinar_id uuid not null references public.webinars on delete cascade,
  question text not null,
  options jsonb not null,
  opened_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.polls enable row level security;
create policy "polls visible for non-draft webinar"
  on public.polls for select using (
    exists (select 1 from public.webinars w where w.id = webinar_id and w.status <> 'draft')
  );
create policy "host manages polls"
  on public.polls for all using (
    exists (select 1 from public.webinars w where w.id = webinar_id and w.host_id = auth.uid())
  );

create table public.poll_votes (
  poll_id uuid not null references public.polls on delete cascade,
  registration_id uuid not null references public.registrations on delete cascade,
  option_index int not null,
  created_at timestamptz not null default now(),
  primary key (poll_id, registration_id)
);
alter table public.poll_votes enable row level security;
create policy "votes readable to host"
  on public.poll_votes for select using (
    exists (
      select 1 from public.polls p
      join public.webinars w on w.id = p.webinar_id
      where p.id = poll_id and w.host_id = auth.uid()
    )
  );
create policy "anyone can vote"
  on public.poll_votes for insert with check (true);

-- Questions
create table public.questions (
  id uuid primary key default gen_random_uuid(),
  webinar_id uuid not null references public.webinars on delete cascade,
  registration_id uuid references public.registrations on delete set null,
  body text not null,
  upvotes int not null default 0,
  answered_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.questions enable row level security;
create policy "questions visible non-draft"
  on public.questions for select using (
    exists (select 1 from public.webinars w where w.id = webinar_id and w.status <> 'draft')
  );
create policy "anyone can ask"
  on public.questions for insert with check (
    exists (select 1 from public.webinars w where w.id = webinar_id and w.status <> 'draft')
  );

-- Offers
create table public.offers (
  id uuid primary key default gen_random_uuid(),
  webinar_id uuid not null references public.webinars on delete cascade,
  title text not null,
  url text not null,
  price_cents int,
  show_at_seconds int,
  hide_at_seconds int,
  created_at timestamptz not null default now()
);
alter table public.offers enable row level security;
create policy "offers visible non-draft"
  on public.offers for select using (
    exists (select 1 from public.webinars w where w.id = webinar_id and w.status <> 'draft')
  );
create policy "host manages offers"
  on public.offers for all using (
    exists (select 1 from public.webinars w where w.id = webinar_id and w.host_id = auth.uid())
  );

-- Email queue
create table public.email_jobs (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registrations on delete cascade,
  kind text not null, -- confirmation | 24h | 1h | live | replay
  send_at timestamptz not null,
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now()
);
alter table public.email_jobs enable row level security;
-- (no client policies — admin/server only)

-- updated_at trigger
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;

create trigger trg_webinars_updated before update on public.webinars
  for each row execute function public.set_updated_at();
create trigger trg_profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

-- Realtime
alter publication supabase_realtime add table public.chat_messages;
alter publication supabase_realtime add table public.webinars;
alter publication supabase_realtime add table public.polls;
alter publication supabase_realtime add table public.questions;
