-- À exécuter dans Supabase > SQL Editor.
create extension if not exists pgcrypto;
create table if not exists public.properties (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 title text not null,
 price numeric,
 city text not null,
 area numeric,
 description text default '',
 scenes jsonb not null default '[]'::jsonb,
 cover_url text,
 published boolean not null default false,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.properties enable row level security;
drop policy if exists "Public can view published properties" on public.properties;
create policy "Public can view published properties" on public.properties for select using (published = true or auth.uid() = owner_id);
drop policy if exists "Owners can insert properties" on public.properties;
create policy "Owners can insert properties" on public.properties for insert to authenticated with check (auth.uid() = owner_id);
drop policy if exists "Owners can update properties" on public.properties;
create policy "Owners can update properties" on public.properties for update to authenticated using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
drop policy if exists "Owners can delete properties" on public.properties;
create policy "Owners can delete properties" on public.properties for delete to authenticated using (auth.uid() = owner_id);

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('panoramas','panoramas',true,36700160,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=true,file_size_limit=36700160,allowed_mime_types=array['image/jpeg','image/png','image/webp'];
drop policy if exists "Authenticated users upload panoramas" on storage.objects;
create policy "Authenticated users upload panoramas" on storage.objects for insert to authenticated with check (bucket_id='panoramas' and (storage.foldername(name))[1]=auth.uid()::text);
drop policy if exists "Public can view panoramas" on storage.objects;
create policy "Public can view panoramas" on storage.objects for select using (bucket_id='panoramas');
drop policy if exists "Owners can delete panoramas" on storage.objects;
create policy "Owners can delete panoramas" on storage.objects for delete to authenticated using (bucket_id='panoramas' and (storage.foldername(name))[1]=auth.uid()::text);
