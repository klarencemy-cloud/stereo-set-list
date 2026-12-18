-- Netlify Blobs replacement: one key/value table, one private bucket for bytes.
-- Only the server's secret key (which bypasses RLS) may touch either.

create sequence public.kv_version_seq;

create table public.kv (
  namespace  text not null,
  key        text collate "C" not null,
  value      text,
  is_bytes   boolean not null default false,
  -- One global sequence, never per key: an etag read before a delete can't match the key recreated later.
  version    bigint not null default nextval('public.kv_version_seq'),
  updated_at timestamptz not null default now(),
  primary key (namespace, key),
  -- Text rows hold their value here; byte rows only mark that the object exists in the bucket.
  constraint kv_value_kind check ((is_bytes and value is null) or (not is_bytes and value is not null))
);

alter table public.kv enable row level security;
revoke all on table public.kv from anon, authenticated;
revoke all on sequence public.kv_version_seq from anon, authenticated;
-- Granted outright, so it works whether or not the project grants API access to new tables by default.
grant select, insert, update, delete on table public.kv to service_role;
grant usage, select on sequence public.kv_version_seq to service_role;

create function public.kv_bump_version() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.version := nextval('public.kv_version_seq');
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function public.kv_bump_version() from public, anon, authenticated;

create trigger kv_bump_version
  before update on public.kv
  for each row execute function public.kv_bump_version();

insert into storage.buckets (id, name, public, file_size_limit)
values ('band', 'band', false, 6291456);
