-- ============================================================================
-- 0014: custom prices for rentals the price list does not cover.
--
-- Paste whole into the Supabase SQL editor. Idempotent: safe to re-run.
-- Changes no row. It only loosens one check on public.bookings.
--
-- Until now a custom price had to record the standard price it replaced. A
-- rental of 28 days or more (or under 3) has no standard price, so the row could
-- not be saved at all. From here:
--   price_override_cents set, standard_price_cents set    custom, standard known
--   price_override_cents set, standard_price_cents NULL   custom, no standard exists
--   both NULL                                             priced from the list
-- A standard price without a custom one is still refused.
-- ============================================================================

set search_path = public, extensions;

alter table public.bookings
  drop constraint if exists bookings_price_override_has_standard;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'bookings_standard_price_needs_override'
       and conrelid = 'public.bookings'::regclass
  ) then
    alter table public.bookings
      add constraint bookings_standard_price_needs_override
      check (standard_price_cents is null or price_override_cents is not null);
  end if;
end $$;

comment on column public.bookings.standard_price_cents is
  'What the price list would have charged, captured when a custom price was set. NULL without a custom price, and NULL when no standard price exists for that length.';

notify pgrst, 'reload schema';
