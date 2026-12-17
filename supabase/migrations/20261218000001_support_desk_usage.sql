-- Support pages: enough about each use to see how a team is using its page, and
-- a number of lookups each page gets a month.
--
-- STILL NOT STORED: the wallet, the transaction, the text pasted in, or anything
-- about the person. What is added is the network, the kind of result, which of
-- our own codes it was, and how long the answer took.
--
-- Safe to run twice, and safe to run before the app that uses it is published.

alter table public.support_desk_events
  add column if not exists chain   text    check (chain is null or char_length(chain) <= 20),
  add column if not exists result  text    check (result is null or result ~ '^[a-z_]{1,20}$'),
  add column if not exists code    text    check (code is null or code ~ '^TXID-[0-9]{4}$'),
  add column if not exists took_ms integer check (took_ms is null or took_ms >= 0);

-- How many lookups a page gets from the first of one month to the first of the next.
alter table public.support_desks
  add column if not exists monthly_limit integer not null default 100 check (monthly_limit between 1 and 100000);

-- 'opened' is a page loaded in somebody's browser, so a link preview in a chat
-- app doesn't count. 'detail' is one transaction opened from a wallet's list:
-- the second half of a lookup already counted, kept for what it says failed.
-- 'example' is our own example being tried, so it is not a lookup either.
-- 'limited' is somebody wanting another lookup after the month's were used up.
alter table public.support_desk_events drop constraint if exists support_desk_events_kind_check;
alter table public.support_desk_events add constraint support_desk_events_kind_check
  check (kind in ('opened','wallet','transaction','contract','detail','example','limited','reply_copied'));
alter table public.support_desk_events drop constraint if exists support_desk_events_outcome_check;
alter table public.support_desk_events add constraint support_desk_events_outcome_check
  check (outcome in ('explained','nothing_found','unanswered','copied','opened','limited'));

-- All-time figures per page. A lookup is now one of three kinds by name, so the
-- new kinds above can't be counted as one.
drop function if exists public.support_desk_stats();
create function public.support_desk_stats()
returns table (
  desk_id        uuid,
  lookups_7d     bigint,
  lookups_30d    bigint,
  lookups_all    bigint,
  explained_all  bigint,
  copied_all     bigint,
  weeks_active   bigint,
  days_active    bigint,
  opened_all     bigint,
  limited_all    bigint,
  last_used_at   timestamptz,
  operator_all   bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    e.desk_id,
    count(*) filter (where theirs and is_lookup and created_at > now() - interval '7 days'),
    count(*) filter (where theirs and is_lookup and created_at > now() - interval '30 days'),
    count(*) filter (where theirs and is_lookup),
    count(*) filter (where theirs and is_lookup and outcome = 'explained'),
    count(*) filter (where theirs and kind = 'reply_copied'),
    count(distinct date_trunc('week', created_at at time zone 'utc')) filter (where theirs and is_lookup),
    count(distinct (created_at at time zone 'utc')::date) filter (where theirs and is_lookup),
    count(*) filter (where theirs and kind = 'opened'),
    count(*) filter (where theirs and kind = 'limited'),
    max(created_at) filter (where theirs and is_lookup),
    count(*) filter (where not theirs)
  from (
    select *, not by_operator as theirs, kind in ('wallet','transaction','contract') as is_lookup
    from public.support_desk_events
  ) e
  group by e.desk_id
$$;

-- Every use in the last N days, counted up. One value rather than rows: the API
-- returns at most 1,000 rows and says nothing about the ones it left out.
create or replace function public.support_desk_usage(days integer default 90)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) from (
    select
      desk_id as desk, to_char(created_at at time zone 'utc', 'YYYY-MM-DD') as day,
      kind, outcome, result, chain, code, took_ms > 5000 as slow, count(*) as n
    from public.support_desk_events
    where not by_operator
      and (created_at at time zone 'utc')::date > (now() at time zone 'utc')::date - least(greatest(days, 1), 366)
    group by 1, 2, 3, 4, 5, 6, 7, 8
  ) r
$$;

revoke all on function public.support_desk_stats() from public, anon, authenticated;
grant execute on function public.support_desk_stats() to service_role;
revoke all on function public.support_desk_usage(integer) from public, anon, authenticated;
grant execute on function public.support_desk_usage(integer) to service_role;
