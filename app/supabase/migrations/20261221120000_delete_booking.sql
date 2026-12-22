-- ============================================================================
-- 0013: delete one booking and its payments, all or nothing.
--
-- Paste whole into the Supabase SQL editor. Idempotent: safe to re-run.
-- Changes no existing row: it only creates a function.
--
-- WHY A FUNCTION. payments.booking_id is ON DELETE RESTRICT, so the ledger rows
-- have to go first. Done as separate API calls, a failure in between would leave
-- a booking whose record of money received is already gone. Inside one function
-- either everything is deleted or nothing is.
--
-- p_expected_payments is how many payment rows the admin was TOLD about in the
-- confirmation. If one was recorded since, nothing is deleted.
--
-- p_delete_client removes the guest record too, but only when this was their
-- only booking. The caller removes the license photo from Storage afterwards,
-- using the path returned here, which is null while another client uses it.
--
-- SERVICE ROLE ONLY. The app calls it after requireAdmin().
-- ============================================================================

create or replace function public.admin_delete_booking(
  p_booking_id        uuid,
  p_expected_payments integer,
  p_delete_client     boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_client   uuid;
  v_payments integer;
  v_photo    text;
  v_client_deleted boolean := false;
begin
  -- Locks the booking, which also blocks a payment being added meanwhile.
  select client_id into v_client
    from public.bookings where id = p_booking_id for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  select count(*) into v_payments
    from public.payments where booking_id = p_booking_id;
  if v_payments <> p_expected_payments then
    return jsonb_build_object('status', 'payments_changed', 'payments', v_payments);
  end if;

  delete from public.payments where booking_id = p_booking_id;
  delete from public.bookings where id = p_booking_id;

  if p_delete_client then
    perform 1 from public.clients where id = v_client for update;
    if not exists (select 1 from public.bookings where client_id = v_client) then
      delete from public.clients where id = v_client
        returning license_photo_path into v_photo;
      v_client_deleted := true;
      if exists (select 1 from public.clients where license_photo_path = v_photo) then
        v_photo := null;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'status', 'deleted',
    'payments', v_payments,
    'client_deleted', v_client_deleted,
    'license_photo_path', v_photo
  );
end;
$$;

revoke all on function public.admin_delete_booking(uuid, integer, boolean) from public, anon, authenticated;
grant execute on function public.admin_delete_booking(uuid, integer, boolean) to service_role;

do $$
begin
  if has_function_privilege('anon', 'public.admin_delete_booking(uuid, integer, boolean)', 'execute')
     or has_function_privilege('authenticated', 'public.admin_delete_booking(uuid, integer, boolean)', 'execute') then
    raise exception 'admin_delete_booking must be callable by the service role only';
  end if;
end $$;

notify pgrst, 'reload schema';
