-- Support desks: one private page per protocol, for its own support team.
--
-- ACCESS. There is no login. The page's address ends in an unguessable link and
-- having it is the permission, so `link` is treated like a key: unique, only
-- ever read with the service role, and replaceable from the admin page when it
-- has reached someone it should not have.
--
-- WHAT IS NOT STORED. A lookup records that the page was used and what came of
-- it. It never records the wallet, the transaction or the text pasted in: those
-- belong to the protocol's customers, and usage can be counted without them.

create table if not exists public.support_desks (
  id            uuid        primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  name          text        not null check (char_length(name) between 1 and 60),
  link          text        not null unique check (link ~ '^[a-z0-9-]{1,40}-[a-z0-9]{16}$'),
  chains        text[]      not null check (cardinality(chains) between 1 and 20),
  -- [{ "address", "chain", "name" }]: the protocol's own contracts, so its
  -- transactions are named in the list. Optional.
  contracts     jsonb       not null default '[]'::jsonb,
  website       text,
  -- A real transaction to try first, so the page never opens empty.
  example       text,
  enabled       boolean     not null default false,
  stage         text        not null default 'ready' check (stage in ('ready','contacted','using','declined')),
  -- When they agreed in writing to be named. Null means do not name them.
  naming_agreed_at timestamptz
);

create table if not exists public.support_desk_events (
  id            bigint      generated always as identity primary key,
  created_at    timestamptz not null default now(),
  desk_id       uuid        not null references public.support_desks(id) on delete cascade,
  kind          text        not null check (kind in ('wallet','transaction','reply_copied')),
  -- 'unanswered' is a network that did not reply. Kept apart from
  -- 'nothing_found' so an outage never reads as "they had no problems".
  outcome       text        not null check (outcome in ('explained','nothing_found','unanswered','copied')),
  -- Our own visits. Counted separately, or the usage figures would be ours.
  by_operator   boolean     not null default false
);

create index if not exists support_desk_events_desk_idx
  on public.support_desk_events (desk_id, created_at desc);

-- Service role only. Row level security with no policy refuses everyone else.
alter table public.support_desks enable row level security;
alter table public.support_desk_events enable row level security;

-- Usage per desk. Operator visits are excluded from every figure but the last.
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
    count(*) filter (where not by_operator and kind <> 'reply_copied' and created_at > now() - interval '7 days'),
    count(*) filter (where not by_operator and kind <> 'reply_copied' and created_at > now() - interval '30 days'),
    count(*) filter (where not by_operator and kind <> 'reply_copied'),
    count(*) filter (where not by_operator and kind <> 'reply_copied' and outcome = 'explained'),
    count(*) filter (where not by_operator and kind = 'reply_copied'),
    count(distinct date_trunc('week', created_at at time zone 'utc')) filter (where not by_operator and kind <> 'reply_copied'),
    max(created_at) filter (where not by_operator),
    count(*) filter (where by_operator)
  from public.support_desk_events e
  group by e.desk_id
$$;

revoke all on function public.support_desk_stats() from public, anon, authenticated;
grant execute on function public.support_desk_stats() to service_role;

comment on table public.support_desks is 'One private support page per protocol. The link is the only credential.';
comment on table public.support_desk_events is 'That a desk was used and what came of it. Never the wallet, transaction or text.';
