-- Support pages in the protocol's own colours, with a contract list a support
-- person can check an address against.
--
-- Logos live here and not in the repository, which is public: a folder of them
-- would be a list of who has a page.

alter table public.support_desks
  -- A small image as a data address, so opening a page asks nobody else for it.
  add column if not exists logo text check (logo is null or (char_length(logo) <= 90000 and logo ~ '^data:image/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$')),
  add column if not exists accent text check (accent is null or accent ~ '^#[0-9a-f]{6}$'),
  add column if not exists background text check (background is null or background ~ '^#[0-9a-f]{6}$'),
  -- Where the contract list came from, and when it was last checked against it.
  add column if not exists contracts_source text,
  add column if not exists contracts_checked_on date;

-- Checking a contract address is a third kind of lookup.
alter table public.support_desk_events drop constraint if exists support_desk_events_kind_check;
alter table public.support_desk_events add constraint support_desk_events_kind_check
  check (kind in ('wallet','transaction','contract','reply_copied'));
