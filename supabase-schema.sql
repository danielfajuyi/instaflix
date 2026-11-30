-- ============================================================
-- Instaflix – Supabase SQL Schema
-- Run this in: Supabase Dashboard → SQL Editor → New Query
-- ============================================================

-- Enable UUID extension
create extension if not exists "pgcrypto";

-- ── Users ────────────────────────────────────────────────────
create table if not exists public.users (
  id          uuid primary key default gen_random_uuid(),
  username    text unique,
  email       text unique not null,
  password    text,                   -- null for Google-only accounts
  google_id            text unique,            -- null for email/password accounts
  avatar               text default '',
  cloudinary_avatar_id text,
  role                 text not null default 'user' check (role in ('user', 'admin')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Auto-update updated_at
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger users_updated_at
  before update on public.users
  for each row execute procedure public.set_updated_at();

-- Indexes
create index if not exists users_email_idx    on public.users (email);
create index if not exists users_google_id_idx on public.users (google_id);

-- ── Links ────────────────────────────────────────────────────
create table if not exists public.links (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users(id) on delete cascade,
  url         text not null,
  caption     text default '' check (char_length(caption) <= 1000),
  tag         text not null check (char_length(tag) between 1 and 50),
  provider    text not null default 'instagram',
  embed_html  text,
  metadata    jsonb default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  -- Each user can only save a URL once
  unique (user_id, url)
);

create trigger links_updated_at
  before update on public.links
  for each row execute procedure public.set_updated_at();

-- Indexes for fast per-user queries
create index if not exists links_user_id_idx         on public.links (user_id);
create index if not exists links_user_tag_idx        on public.links (user_id, tag);
create index if not exists links_user_created_idx    on public.links (user_id, created_at desc);

-- ── Row Level Security ───────────────────────────────────────
-- The backend uses the service-role key which BYPASSES RLS.
-- Enable RLS anyway so the anon/public key can't read data directly.

alter table public.users enable row level security;
alter table public.links enable row level security;

-- No public access via anon key (backend service role bypasses this)
create policy "No anon read on users" on public.users
  for all using (false);

create policy "No anon read on links" on public.links
  for all using (false);
