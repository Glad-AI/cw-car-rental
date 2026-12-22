/**
 * Changing, cancelling and deleting a booking that already exists. Service role,
 * RLS bypassed: import ONLY from server functions that have already called
 * requireAdmin() (src/lib/api/admin.functions.ts).
 *
 * THREE RULES
 *
 * 1. THE PRICE NEVER MOVES BY ITSELF. A booking keeps the total that was agreed.
 *    When an edit changes the length or the car, the admin says what happens to
 *    the price (keep it, take the price list, or type one); nothing here
 *    re-quotes a booking as a side effect of a date change.
 *
 * 2. THE EXCLUSION CONSTRAINT DECIDES. The overlap read below exists to say WHO
 *    has the car. Whether the edit is allowed is settled by the UPDATE itself:
 *    a 23P01 from bookings_no_double_booking_vehicle is reported as a clash and
 *    nothing is changed.
 *
 * 3. AN EDIT LEAVES A TRACE. One line saying who changed what, from what, is
 *    appended to admin_notes. updated_at is stamped by the database trigger.
 */
import { locationLabel } from "../../content/brand";
import { isCountry } from "../../content/countries";
import { LICENSE_BUCKET, LICENSE_PHOTO_PATH_RE } from "../booking/license";
import {
  MONTHLY_PERIOD_DAYS,
  ownPriceNeededMessage,
  quoteRental,
  rentalDays,
  toTimestamp,
  type RentalType,
} from "../booking/rental";
import { supabaseAdmin } from "../supabase/admin.server";
import type { Booking, Client } from "../supabase/types";
import { curacaoNow } from "./clock";
import { vehicleLabel } from "./fleet";
import { formatDateLong, formatMoney, formatTime } from "./format";
import { syncBookingPaymentStatus } from "./payments.server";
import type { BookingCancelResult, BookingDeleteResult, BookingEditResult } from "./types";

const EXCLUSION_VIOLATION = "23P01";
const CANCELLED = "cancelled";

export interface EditBookingInput {
  bookingId: string;
  /** updated_at as the form loaded it, so two open tabs cannot overwrite each
   *  other: the write applies to the row the admin saw, or to nothing. */
  expectedUpdatedAt: string;
  vehicleId: string;
  pickupDate: string;
  /** 'HH:MM:SS'. Any time of day: the public 08:00 to 20:00 list is a rule for
   *  guests, not for the owner. */
  pickupTime: string;
  returnDate: string;
  returnTime: string;
  pickupLocation: string;
  returnLocation: string;
  flightNumber: string | null;
  specialRequests: string | null;
  adminNotes: string | null;
  guest: { fullName: string; email: string; phone: string; country: string | null };
  price:
    | { mode: "keep" }
    | { mode: "standard" }
    | { mode: "own"; totalCents: number; note: string | null };
  editedBy: string;
}

type Refusal = Extract<BookingEditResult, { ok: false }>;
const refuse = (reason: Refusal["reason"], message: string): Refusal => ({
  ok: false,
  reason,
  message,
});

const GONE = "That booking no longer exists.";
const STALE =
  "This booking was changed while the form was open. Nothing was saved. Reload to see the current version.";

const clean = (value: string | null | undefined) => value?.trim() || null;
const at = (date: string, time: string) => `${formatDateLong(date)} ${formatTime(time)}`;

/** "[21 Dec 2026 14:05, clay@…] text", added under whatever was there. */
function appendLog(notes: string | null, by: string, text: string): string {
  const [date, time] = curacaoNow().timestamp.split("T");
  const line = `[${at(date, time)}, ${by}] ${text}`;
  return notes ? `${notes}\n${line}` : line;
}

type PriceColumns = Pick<
  Booking,
  | "total_price"
  | "rental_type"
  | "discount_pct"
  | "discount_cents"
  | "price_override_cents"
  | "price_override_note"
  | "standard_price_cents"
>;

/** What the edit does to the money: the columns to write (null for "leave them
 *  alone"), or why it cannot be done. */
function resolvePrice(
  input: EditBookingInput,
  current: Booking,
  listing: { id: string; daily_rate: number; monthly_rate: number },
): { ok: true; columns: PriceColumns | null } | Refusal {
  const days = rentalDays(input.pickupDate, input.returnDate);
  const sameLength = days === rentalDays(current.pickup_date, current.return_date);
  const samePriceBasis = sameLength && listing.id === current.car_id;

  if (input.price.mode === "keep" && samePriceBasis) return { ok: true, columns: null };

  // The flat monthly rate buys exactly one period. A monthly rental made longer
  // or shorter is priced by the day (or by hand) from then on, otherwise the
  // extra weeks would be free.
  const rentalType: RentalType =
    current.rental_type === "monthly" && (sameLength || days === MONTHLY_PERIOD_DAYS)
      ? "monthly"
      : "daily";
  const quote = quoteRental({
    rentalType,
    rates: { dailyRateCents: listing.daily_rate, monthlyRateCents: listing.monthly_rate },
    pickupDate: input.pickupDate,
    returnDate: input.returnDate,
  });
  const base = { rental_type: rentalType, discount_pct: 0, discount_cents: 0 };

  if (input.price.mode === "standard") {
    if (!quote.ok) return refuse("invalid", ownPriceNeededMessage(quote));
    return {
      ok: true,
      columns: {
        ...base,
        total_price: quote.quote.totalCents,
        price_override_cents: null,
        price_override_note: null,
        standard_price_cents: null,
      },
    };
  }

  // No standard price for this length: a price-list total cannot simply be
  // carried over to it. Someone has to name the price, unless they already did.
  if (!quote.ok && input.price.mode === "keep" && current.price_override_cents === null) {
    return refuse("invalid", ownPriceNeededMessage(quote));
  }

  // Keeping an agreed total over different dates or a different car makes it a
  // custom price, and it is recorded as one.
  const own =
    input.price.mode === "own"
      ? { totalCents: input.price.totalCents, note: clean(input.price.note) }
      : {
          totalCents: current.total_price,
          note: current.price_override_note ?? "Price kept when the booking was changed",
        };
  if (!Number.isInteger(own.totalCents) || own.totalCents <= 0) {
    return refuse("invalid", "A custom price must be more than zero.");
  }
  return {
    ok: true,
    columns: {
      ...base,
      total_price: own.totalCents,
      price_override_cents: own.totalCents,
      price_override_note: own.note,
      standard_price_cents: quote.ok ? quote.quote.totalCents : null,
    },
  };
}

/** Who holds this car over the window, if anyone other than this booking. */
async function findClash(input: EditBookingInput) {
  const { data, error } = await supabaseAdmin()
    .from("bookings")
    .select("pickup_date, pickup_time, return_date, return_time, clients ( full_name )")
    .eq("vehicle_id", input.vehicleId)
    .neq("id", input.bookingId)
    .neq("booking_status", CANCELLED)
    .lt("pickup_at", toTimestamp(input.returnDate, input.returnTime))
    .gt("return_at", toTimestamp(input.pickupDate, input.pickupTime))
    .order("pickup_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Booking edit: failed to check the car: ${error.message}`);
  return data;
}

export async function editBooking(input: EditBookingInput): Promise<BookingEditResult> {
  const db = supabaseAdmin();

  if (
    toTimestamp(input.returnDate, input.returnTime) <=
    toTimestamp(input.pickupDate, input.pickupTime)
  ) {
    return refuse("invalid", "The return must be after the pickup.");
  }

  const [bookingRes, vehicleRes] = await Promise.all([
    db
      .from("bookings")
      .select("*, clients ( * ), vehicles ( color, plate_number ), cars ( model )")
      .eq("id", input.bookingId)
      .maybeSingle(),
    db
      .from("vehicles")
      .select(
        "id, listing_id, color, plate_number, status, cars ( id, model, daily_rate, monthly_rate )",
      )
      .eq("id", input.vehicleId)
      .maybeSingle(),
  ]);
  if (bookingRes.error)
    throw new Error(`Booking edit: failed to load: ${bookingRes.error.message}`);
  if (vehicleRes.error)
    throw new Error(`Booking edit: failed to load the car: ${vehicleRes.error.message}`);
  if (!bookingRes.data) return refuse("not_found", GONE);

  const current = bookingRes.data as unknown as Booking & {
    clients: Client;
    vehicles: { color: string; plate_number: string | null };
    cars: { model: string };
  };
  if (current.booking_status === CANCELLED) {
    return refuse("invalid", "This booking is cancelled, so it can no longer be changed.");
  }
  if (current.updated_at !== input.expectedUpdatedAt) return refuse("stale", STALE);

  const vehicle = vehicleRes.data;
  const listing = vehicle?.cars as unknown as {
    id: string;
    model: string;
    daily_rate: number;
    monthly_rate: number;
  } | null;
  if (!vehicle || !listing) return refuse("not_found", "That car is not in the fleet.");
  // Only when the car CHANGES: correcting a phone number must not be blocked
  // because the car already on the booking went into the shop.
  if (vehicle.id !== current.vehicle_id && vehicle.status !== "available") {
    return refuse("vehicle_off_road", "That car is off the road. Pick another car.");
  }

  // ── the guest ────────────────────────────────────────────────────────────
  // Checked only where a value changed, so an older record with, say, a short
  // phone number does not block an unrelated edit.
  const client = current.clients;
  const guest = {
    full_name: input.guest.fullName.trim(),
    email: input.guest.email.trim().toLowerCase(),
    phone: input.guest.phone.trim(),
    country_of_residence: clean(input.guest.country),
  };
  const guestPatch: Partial<typeof guest> = {};
  if (guest.full_name !== client.full_name) {
    if (!guest.full_name) return refuse("invalid", "The guest needs a name.");
    guestPatch.full_name = guest.full_name;
  }
  if (guest.email !== client.email) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guest.email)) {
      return refuse("invalid", "That email does not look complete.");
    }
    guestPatch.email = guest.email;
  }
  if (guest.phone !== client.phone) {
    if (guest.phone.length < 5) return refuse("invalid", "That phone number is too short.");
    guestPatch.phone = guest.phone;
  }
  if (guest.country_of_residence !== client.country_of_residence) {
    if (guest.country_of_residence && !isCountry(guest.country_of_residence)) {
      return refuse("invalid", "Pick the country from the list.");
    }
    guestPatch.country_of_residence = guest.country_of_residence;
  }

  // ── the price ────────────────────────────────────────────────────────────
  const price = resolvePrice(input, current, listing);
  if (!price.ok) return price;

  // ── what changed, in words ───────────────────────────────────────────────
  // Locations compare as DISPLAYED: an old booking stores "airport" and the form
  // shows its full label, which is not a change.
  const pickupLocation =
    input.pickupLocation.trim() === locationLabel(current.pickup_location)
      ? current.pickup_location
      : input.pickupLocation.trim();
  const returnLocation =
    input.returnLocation.trim() === locationLabel(current.return_location)
      ? current.return_location
      : input.returnLocation.trim();
  const total = price.columns?.total_price ?? current.total_price;

  const changes: string[] = [];
  const note = (label: string, before: string | null, after: string | null) => {
    if (before !== after) changes.push(`${label}: ${before ?? "none"} → ${after ?? "none"}`);
  };
  note(
    "pickup",
    at(current.pickup_date, current.pickup_time),
    at(input.pickupDate, input.pickupTime),
  );
  note(
    "return",
    at(current.return_date, current.return_time),
    at(input.returnDate, input.returnTime),
  );
  if (vehicle.id !== current.vehicle_id) {
    note(
      "car",
      `${current.cars.model} ${vehicleLabel(current.vehicles)}`,
      `${listing.model} ${vehicleLabel(vehicle)}`,
    );
  }
  note("price", formatMoney(current.total_price), formatMoney(total));
  note("pickup location", locationLabel(current.pickup_location), locationLabel(pickupLocation));
  note("return location", locationLabel(current.return_location), locationLabel(returnLocation));
  note("flight", current.flight_number, clean(input.flightNumber));
  if (clean(input.specialRequests) !== clean(current.special_requests)) {
    changes.push("special requests changed");
  }
  note("guest name", client.full_name, guest.full_name);
  note("guest email", client.email, guest.email);
  note("guest phone", client.phone, guest.phone);
  note("guest country", client.country_of_residence, guest.country_of_residence);

  const newNotes = clean(input.adminNotes);
  if (changes.length === 0 && !price.columns && newNotes === clean(current.admin_notes)) {
    return { ok: true, notice: "Nothing was changed." };
  }

  // ── the car over the new window ──────────────────────────────────────────
  const name = `${listing.model} ${vehicleLabel(vehicle)}`;
  const clash = await findClash(input);
  if (clash) {
    const who = (clash.clients as unknown as { full_name: string } | null)?.full_name;
    return refuse(
      "date_conflict",
      `${name} is already booked from ${at(clash.pickup_date, clash.pickup_time)} to ` +
        `${at(clash.return_date, clash.return_time)}${who ? ` for ${who}` : ""}. ` +
        "Nothing was changed. Pick another car or other dates.",
    );
  }

  const { data: updated, error } = await db
    .from("bookings")
    .update({
      car_id: listing.id,
      vehicle_id: vehicle.id,
      pickup_date: input.pickupDate,
      pickup_time: input.pickupTime,
      return_date: input.returnDate,
      return_time: input.returnTime,
      pickup_location: pickupLocation,
      return_location: returnLocation,
      flight_number: clean(input.flightNumber),
      special_requests: clean(input.specialRequests),
      admin_notes: changes.length
        ? appendLog(newNotes, input.editedBy, `Edited. ${changes.join("; ")}`)
        : newNotes,
      ...(price.columns ?? {}),
    })
    .eq("id", input.bookingId)
    .eq("updated_at", input.expectedUpdatedAt)
    .neq("booking_status", CANCELLED)
    .select("id")
    .maybeSingle();

  if (error) {
    if (error.code === EXCLUSION_VIOLATION) {
      return refuse(
        "date_conflict",
        `${name} was just booked over those dates. Nothing was changed. Pick another car or other dates.`,
      );
    }
    throw new Error(`Booking edit: failed to save: ${error.message}`);
  }
  if (!updated) return refuse("stale", STALE);

  // The booking first, the guest second: the booking is the write that can be
  // refused, and a refused edit must not leave half of itself on the guest.
  const notices: string[] = [];
  if (Object.keys(guestPatch).length > 0) {
    const { error: guestError } = await db.from("clients").update(guestPatch).eq("id", client.id);
    if (guestError) {
      console.error(`Booking edit: guest update failed: ${guestError.message}`);
      notices.push("The booking was saved, but the guest's details were not. Try those again.");
    }
  }

  // A different total can turn "paid" into "part paid". The ledger knows; a
  // status with no payments behind it was set by hand and is left for a person.
  if (total !== current.total_price) {
    const { count, error: countError } = await db
      .from("payments")
      .select("id", { count: "exact", head: true })
      .eq("booking_id", input.bookingId);
    if (countError) throw new Error(`Booking edit: failed to read payments: ${countError.message}`);
    if (count) await syncBookingPaymentStatus(input.bookingId);
    else if (current.payment_status === "paid") {
      notices.push("The price changed, and this booking is still marked paid. Check the payment.");
    }
  }

  return { ok: true, notice: notices.join(" ") || "Changes saved." };
}

/**
 * Cancel: the booking and its payments stay, the car is released.
 *
 * Nothing else has to happen for the car to be free. The exclusion constraint
 * and every availability query skip cancelled rows.
 */
export async function cancelBooking(input: {
  bookingId: string;
  cancelledBy: string;
}): Promise<BookingCancelResult> {
  const db = supabaseAdmin();
  const { data: current, error } = await db
    .from("bookings")
    .select("booking_status, admin_notes, updated_at")
    .eq("id", input.bookingId)
    .maybeSingle();
  if (error) throw new Error(`Booking cancel: failed to load: ${error.message}`);
  if (!current) return { ok: false, message: GONE };
  if (current.booking_status === CANCELLED) return { ok: true };

  const { data, error: writeError } = await db
    .from("bookings")
    .update({
      booking_status: CANCELLED,
      admin_notes: appendLog(current.admin_notes, input.cancelledBy, "Cancelled."),
    })
    .eq("id", input.bookingId)
    .eq("updated_at", current.updated_at)
    .select("id")
    .maybeSingle();
  if (writeError) throw new Error(`Booking cancel: failed to save: ${writeError.message}`);
  if (!data) {
    return { ok: false, message: "This booking changed at the same moment. Please try again." };
  }
  return { ok: true };
}

/**
 * Delete for good: the booking, its payment rows, and optionally a guest record
 * nothing else uses. One database function does it, so it is all or nothing
 * (see migration 20261221120000_delete_booking.sql).
 */
export async function deleteBooking(input: {
  bookingId: string;
  expectedPayments: number;
  deleteClient: boolean;
}): Promise<BookingDeleteResult> {
  const db = supabaseAdmin();
  const { data, error } = await db.rpc("admin_delete_booking", {
    p_booking_id: input.bookingId,
    p_expected_payments: input.expectedPayments,
    p_delete_client: input.deleteClient,
  });
  if (error) throw new Error(`Booking delete: failed: ${error.message}`);

  if (data.status === "not_found") return { ok: false, message: GONE };
  if (data.status === "payments_changed") {
    return {
      ok: false,
      message: `Nothing was deleted: this booking now has ${data.payments} payments. Reload and check them first.`,
    };
  }

  const photo = data.license_photo_path;
  let photoLeft = false;
  if (photo && LICENSE_PHOTO_PATH_RE.test(photo)) {
    const { error: photoError } = await db.storage.from(LICENSE_BUCKET).remove([photo]);
    if (photoError) {
      photoLeft = true;
      console.error(`Booking delete: license photo not removed: ${photoError.message}`);
    }
  }
  return {
    ok: true,
    message: [
      "Booking deleted.",
      data.payments ? `${data.payments} payment record(s) deleted with it.` : "",
      data.client_deleted ? "The guest record was removed too." : "",
      photoLeft ? "The licence photo could not be removed from storage." : "",
    ]
      .filter(Boolean)
      .join(" "),
  };
}
