/**
 * Pure rental domain logic — no React, no Supabase, no I/O.
 *
 * Imported by BOTH the browser (calendar, wizard) and the server functions, so
 * the price the guest is shown and the price the server charges come from one
 * implementation. The server still recomputes rather than trusting the client;
 * sharing the function just means the two agree when nobody is cheating.
 *
 * DAY MODEL — a rental occupies the HALF-OPEN interval [pickup, return). This
 * is the same rule the `bookings_no_double_booking_vehicle` exclusion
 * constraint enforces in Postgres; keep the two in step.
 *
 * The constraint works on real timestamps (date + the guest's chosen time), so
 * it is the authority on whether two bookings collide. The helpers below that
 * work on DATES alone (carFreeForRange, dayFullyBooked, splitFleet) only feed
 * the calendar and the instant car-step preview: they treat a return day as
 * free, which is a good hint and not a guarantee, since a car due back at 18:00
 * cannot go out at 09:00 that day. The server's time-aware answer replaces the
 * preview as soon as it lands, and the constraint settles any race.
 *
 * Billing stays by calendar day: the times decide WHEN the handovers happen,
 * not how many days are charged.
 *
 * MONEY — cents everywhere, matching the database. Only src/lib/money.ts
 * converts, and it prints XCG (the Caribbean guilder), which is what CW quotes.
 */
export { formatMoney } from "../money";

/** The handover time used when nobody chose one. The public wizard now asks
 *  for real times (HANDOVER_TIMES below); this default covers the paths that
 *  still do not, such as the CRM's manual booking form, and preselects the
 *  wizard's pickers. */
export const DEFAULT_HANDOVER_TIME = "10:00:00";
/** Kept for the CRM's manual booking path, which has no time picker yet. */
export const PICKUP_TIME = DEFAULT_HANDOVER_TIME;
export const RETURN_TIME = DEFAULT_HANDOVER_TIME;

/**
 * The wall-clock times a guest can pick for pickup and drop-off: every half
 * hour from 08:00 to 20:00. 'HH:MM:SS', the shape the `time` columns store.
 *
 * A fixed list rather than a free time input, for the same reason as the price
 * book: the server re-validates against it, so a crafted request cannot ask for
 * a 03:17 handover nobody will be awake for.
 */
export const HANDOVER_TIMES: readonly string[] = Array.from({ length: 25 }, (_, i) => {
  const minutes = 8 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}:00`;
});

/** The handover times a car can still be offered for a pair of dates, as
 *  findHandoverSlots works them out on the server. */
export interface HandoverSlots {
  /** 'HH:MM:SS', in HANDOVER_TIMES order. */
  pickupTimes: string[];
  /** For each offered pickup time, the return times that work with it. */
  returnTimes: Record<string, string[]>;
}

export function isHandoverTime(value: unknown): value is string {
  return typeof value === "string" && HANDOVER_TIMES.includes(value);
}

/** 'HH:MM:SS' → 'HH:MM', how times print everywhere on the site. */
export const fmtTime = (time: string) => time.slice(0, 5);

/** How far ahead the calendar loads existing bookings. */
export const CALENDAR_HORIZON_DAYS = 240;

export const DAY_MS = 86_400_000;

/** 'YYYY-MM-DD' in LOCAL time — never toISOString(), which shifts to UTC and
 *  silently moves the date backwards for anyone west of Greenwich. */
export function toKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

export function fromKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export const fmtDay = (d: Date) =>
  d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

/**
 * Billable days between two 'YYYY-MM-DD' keys. Minimum 1: a same-day rental
 * still costs a day.
 *
 * Uses UTC.parse on the date parts so DST transitions cannot make a day come
 * out as 23 or 25 hours and round the wrong way.
 */
export function rentalDays(pickupDate: string, returnDate: string): number {
  const [ay, am, ad] = pickupDate.split("-").map(Number);
  const [by, bm, bd] = returnDate.split("-").map(Number);
  const a = Date.UTC(ay, am - 1, ad);
  const b = Date.UTC(by, bm - 1, bd);
  return Math.max(1, Math.round((b - a) / DAY_MS));
}

/** 'YYYY-MM-DD' + n days, in UTC arithmetic for the same DST reason as above. */
export function addDaysToKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + days));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-${String(
    shifted.getUTCDate(),
  ).padStart(2, "0")}`;
}

/* ------------------------------------------------------------------ */
/* THE PRICE BOOK                                                      */
/* ------------------------------------------------------------------ */

/**
 * How a rental is priced. Two products, not two views of one:
 *
 *   daily    a date range. Billed per day at the car's daily_rate: the total
 *            is days x daily rate, with nothing taken off for length.
 *   monthly  a flat monthly_rate for a ~30-day period. No day count: the
 *            monthly rate IS the long-stay price.
 *
 * There are NO length discounts (removed Nov 2026, at Clay's request). A longer
 * daily rental costs exactly more days; the only long-stay price is the monthly
 * product. Do not reintroduce a tier here without him asking for it.
 */
export const RENTAL_TYPES = ["daily", "monthly"] as const;
export type RentalType = (typeof RENTAL_TYPES)[number];

export function isRentalType(value: unknown): value is RentalType {
  return typeof value === "string" && (RENTAL_TYPES as readonly string[]).includes(value);
}

/** Nobody collects a car for two days. Enforced in the calendar, in the server
 *  function, and stated on screen — not just refused. */
export const MIN_RENTAL_DAYS = 3;

/**
 * The longest daily rental this site will price by itself.
 *
 * 28 days and over is a month-plus stay, which is a conversation (insurance,
 * servicing mid-rental, a rate that is not on the price list) rather than a
 * checkout. The flow sends those to us instead of inventing a number — see
 * `custom_quote` below. It is deliberately NOT silently converted into a
 * monthly booking: a guest asking for 35 days has not asked for 30.
 */
export const MAX_SELF_SERVICE_DAYS = 27;

/** What "a month" means when a monthly rental is booked. Roughly a month, said
 *  plainly, rather than a calendar month that would make February cheaper. */
export const MONTHLY_PERIOD_DAYS = 30;

/** The return date a monthly rental runs to, given its pickup day. */
export function monthlyReturnDate(pickupDate: string): string {
  return addDaysToKey(pickupDate, MONTHLY_PERIOD_DAYS);
}

/**
 * The dates and times a booking actually occupies.
 *
 * For a monthly rental the return date is DERIVED, never accepted: the guest
 * picks a start day and the period is fixed. The server calls this before it
 * checks availability and before it prices, so the window it books is the
 * window it quoted.
 */
export function resolveWindow(
  rentalType: RentalType,
  pickupDate: string,
  returnDate?: string | null,
  pickupTime: string = DEFAULT_HANDOVER_TIME,
  returnTime: string = DEFAULT_HANDOVER_TIME,
): { pickupDate: string; returnDate: string; pickupTime: string; returnTime: string } {
  return {
    pickupDate,
    returnDate: rentalType === "monthly" ? monthlyReturnDate(pickupDate) : (returnDate ?? ""),
    pickupTime,
    returnTime,
  };
}

export interface Quote {
  rentalType: RentalType;
  /** Billable days. For a monthly rental this is the period length, not a
   *  billing unit — the total does not depend on it. */
  days: number;
  /** Cents. The daily rate for a daily rental, the monthly rate for a monthly
   *  one. What the total was built from, whichever product this is. */
  rateCents: number;
  /** Cents. What the guest is charged: days x rateCents for a daily rental,
   *  rateCents itself for a monthly one. */
  totalCents: number;
}

/** Why a rental could not be self-service priced. Each one has its own thing to
 *  say to the guest, so they are distinct rather than one "invalid". */
export type QuoteRefusal = "below_minimum" | "custom_quote" | "monthly_unavailable";

export type QuoteResult =
  | { ok: true; quote: Quote }
  | { ok: false; reason: QuoteRefusal; message: string; days: number };

export interface RateCard {
  /** Cents per rental day. */
  dailyRateCents: number;
  /** Cents for a ~30-day period. 0 means this car is not offered monthly. */
  monthlyRateCents: number;
}

export const MIN_RENTAL_MESSAGE = `Our minimum rental is ${MIN_RENTAL_DAYS} days.`;

/** Guest-facing, so it follows the brand copy rule: no em or en dashes. */
export const CUSTOM_QUOTE_MESSAGE =
  `${MAX_SELF_SERVICE_DAYS + 1} days or more is beyond our standard rates. ` +
  "Message us and we will put together a custom quote.";

/**
 * What the BACK OFFICE says when the price list has no answer. "Message us" is
 * for guests; an admin can simply set the price.
 */
export function ownPriceNeededMessage(refusal: { reason: QuoteRefusal; days: number }): string {
  if (refusal.reason === "custom_quote") {
    return `There is no standard price for ${refusal.days} days. Switch on "Set own price" to book it.`;
  }
  if (refusal.reason === "below_minimum") {
    return `${MIN_RENTAL_MESSAGE} Switch on "Set own price" to book it anyway.`;
  }
  return 'This car has no monthly rate. Switch on "Set own price", or pick another car.';
}

/**
 * THE pricing rule, for both products.
 *
 * The server calls this with rates it read from the database and dates it
 * derived itself, never with a number that came from the browser. The wizard
 * calls it too, with the same inputs, so what a guest is shown and what the
 * server charges come from one implementation — but the server's answer is the
 * one that is stored.
 *
 * Returns a result rather than throwing: "3-day minimum" and "talk to us about
 * a month" are things to SAY to a guest mid-flow, not exceptions.
 */
export function quoteRental(input: {
  rentalType: RentalType;
  rates: RateCard;
  pickupDate: string;
  returnDate: string;
}): QuoteResult {
  const days = rentalDays(input.pickupDate, input.returnDate);

  if (input.rentalType === "monthly") {
    if (input.rates.monthlyRateCents <= 0) {
      return {
        ok: false,
        reason: "monthly_unavailable",
        message: "This car is not offered on a monthly rate. Pick another, or message us.",
        days,
      };
    }
    return {
      ok: true,
      quote: {
        rentalType: "monthly",
        days,
        rateCents: input.rates.monthlyRateCents,
        totalCents: input.rates.monthlyRateCents,
      },
    };
  }

  if (days < MIN_RENTAL_DAYS) {
    return { ok: false, reason: "below_minimum", message: MIN_RENTAL_MESSAGE, days };
  }
  if (days > MAX_SELF_SERVICE_DAYS) {
    return { ok: false, reason: "custom_quote", message: CUSTOM_QUOTE_MESSAGE, days };
  }

  return {
    ok: true,
    quote: {
      rentalType: "daily",
      days,
      rateCents: input.rates.dailyRateCents,
      // Integer cents times an integer day count: exact, nothing to round.
      totalCents: input.rates.dailyRateCents * days,
    },
  };
}

/** A date range a car is already spoken for. Dates are 'YYYY-MM-DD'. */
export interface BusyRange {
  carId: string;
  pickupDate: string;
  returnDate: string;
}

/**
 * Do [aStart, aEnd) and [bStart, bEnd) overlap? Half-open, so touching
 * endpoints do not collide. String comparison is valid because 'YYYY-MM-DD'
 * sorts lexicographically.
 */
export function rangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/** True if this car has no booking colliding with [pickupDate, returnDate). */
export function carFreeForRange(
  busy: readonly BusyRange[],
  carId: string,
  pickupDate: string,
  returnDate: string,
): boolean {
  return !busy.some(
    (b) =>
      b.carId === carId && rangesOverlap(pickupDate, returnDate, b.pickupDate, b.returnDate),
  );
}

/**
 * True when every car in the fleet is occupied on this single day — the
 * calendar hard-disables those. A day is "occupied" for the range
 * [day, day+1), matching the half-open model: a car returning at 10:00 on a
 * day is available to rent that same day.
 */
export function dayFullyBooked(
  busy: readonly BusyRange[],
  carIds: readonly string[],
  dayKey: string,
): boolean {
  if (carIds.length === 0) return false;
  const next = toKey(new Date(fromKey(dayKey).getTime() + DAY_MS));
  return carIds.every((id) => !carFreeForRange(busy, id, dayKey, next));
}

/** Split a fleet into what's bookable for a range and what isn't. */
export function splitFleet<T extends { id: string }>(
  cars: readonly T[],
  busy: readonly BusyRange[],
  pickupDate: string,
  returnDate: string,
): { available: T[]; unavailable: T[] } {
  const available: T[] = [];
  const unavailable: T[] = [];
  for (const car of cars) {
    (carFreeForRange(busy, car.id, pickupDate, returnDate) ? available : unavailable).push(car);
  }
  return { available, unavailable };
}

/**
 * 'YYYY-MM-DD' + 'HH:MM:SS' → the naive timestamp string Postgres compares the
 * generated pickup_at / return_at columns against.
 *
 * Deliberately NOT an ISO instant: those columns are `timestamp` WITHOUT time
 * zone (wall clock, per the migration's header note). Sending a 'Z'-suffixed
 * value would make PostgREST coerce through UTC and shift every comparison by
 * the offset.
 */
export function toTimestamp(date: string, time: string): string {
  return `${date}T${time}`;
}
