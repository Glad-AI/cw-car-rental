-- ============================================================================
-- 0015: license plates, as given by Clay (December 2026).
--
-- Paste whole into the Supabase SQL editor. Idempotent: safe to re-run.
-- Touches public.vehicles.plate_number on four rows and nothing else.
--
-- Matched on listing + colour, which is unique for all four. A plate is only
-- filled in where there is none, so one corrected later in the CRM survives a
-- re-run. The Nissan Versa in grey (listed as Silver) has no plate yet.
-- ============================================================================

set search_path = public, extensions;

do $$
declare
  car     record;
  matches integer;
begin
  for car in
    select * from (values
      ('chevrolet-spark-black', 'Black', 'M 66-10'),
      ('chevrolet-spark-black', 'Grey',  'B 56-71'),
      ('mazda-3-grey',          'Grey',  'B 5-0'),
      ('nissan-versa-red',      'Red',   'M 53-15')
    ) as t (listing, colour, plate)
  loop
    select count(*) into matches from public.vehicles
     where listing_id = car.listing and color = car.colour;
    if matches <> 1 then
      raise exception '% % matches % vehicles, expected exactly 1', car.listing, car.colour, matches;
    end if;

    update public.vehicles set plate_number = car.plate
     where listing_id = car.listing and color = car.colour and plate_number is null;
  end loop;
end $$;
