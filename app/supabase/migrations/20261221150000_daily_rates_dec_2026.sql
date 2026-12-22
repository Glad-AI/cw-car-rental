-- ============================================================================
-- 0016: new daily rates (Clay, December 2026).
--
--   Mazda 3          XCG 70 -> 75
--   Nissan Versa     XCG 70 -> 75   (both listings)
--   Chevrolet Spark  XCG 60 -> 65
--
-- Paste whole into the Supabase SQL editor. Apply together with the matching
-- deploy: the fleet cards on the website carry the same numbers.
--
-- NEW BOOKINGS ONLY. This changes public.cars and nothing else. Every booking
-- stores its own total_price, struck when it was taken, and nothing recomputes
-- it from these rates. Monthly rates are unchanged.
--
-- Guarded on the old rate, so a re-run is a no-op and never undoes a rate
-- edited in the CRM since.
-- ============================================================================

set search_path = public, extensions;

update public.cars set daily_rate = 7500 where id = 'mazda-3-grey'          and daily_rate = 7000;
update public.cars set daily_rate = 7500 where id = 'nissan-versa-red'      and daily_rate = 7000;
update public.cars set daily_rate = 7500 where id = 'nissan-versa-silver'   and daily_rate = 7000;
update public.cars set daily_rate = 6500 where id = 'chevrolet-spark-black' and daily_rate = 6000;
