/**
 * /admin/bookings/:id/edit: change a booking that already exists.
 *
 * AVAILABILITY is asked again whenever the dates or times change, leaving this
 * booking itself out, so its own car reads as free and extending it works. The
 * database has the last word when it is saved.
 *
 * THE PRICE DOES NOT FOLLOW THE DATES. When the length or the car changes, the
 * admin has to say what happens to the price before saving. A quiet re-quote
 * would change what a guest agreed to; quietly keeping the old total would give
 * the extra days away.
 */
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import {
  LocationInput,
  VehiclePicker,
  inputClass,
  labelClass,
  parseAmountToCents,
} from "../../../components/admin/booking-form";
import AdminShell from "../../../components/admin/shell";
import { Button, Field, Panel } from "../../../components/admin/ui";
import CountrySelect from "../../../components/booking/country-select";
import {
  fetchAdminBooking,
  fetchManualBookingOptions,
  updateBooking,
} from "../../../lib/api/admin.functions";
import { setFlash } from "../../../lib/admin/flash";
import { formatDate, formatMoney, formatTime } from "../../../lib/admin/format";
import type { BookingDetail, ManualBookingOptions } from "../../../lib/admin/types";
import {
  MONTHLY_PERIOD_DAYS,
  ownPriceNeededMessage,
  quoteRental,
  rentalDays,
} from "../../../lib/booking/rental";
import { CURRENCY_CODE } from "../../../lib/money";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;

export const Route = createFileRoute("/admin/_shell/bookings/$bookingId_/edit")({
  loader: async ({ params }) => {
    const { admin, booking } = await fetchAdminBooking({ data: { bookingId: params.bookingId } });
    if (!booking) return { admin, booking: null, options: null };
    const { options } = await fetchManualBookingOptions({
      data: {
        pickupDate: booking.pickupDate,
        pickupTime: booking.pickupTime,
        returnDate: booking.returnDate,
        returnTime: booking.returnTime,
        excludeBookingId: booking.id,
      },
    });
    return { admin, booking, options };
  },
  head: () => ({ meta: [{ title: "Edit booking | CW back office" }] }),
  component: EditBookingPage,
});

function EditBookingPage() {
  const { admin, booking, options } = Route.useLoaderData();

  if (!booking || !options || booking.bookingStatus === "cancelled") {
    return (
      <AdminShell admin={admin} title="Edit booking">
        <Panel>
          <p className="px-4 py-8 text-center text-[13px] text-cw-ink/60">
            {booking
              ? "This booking is cancelled, so it can no longer be changed."
              : "That booking does not exist. It may have been deleted."}{" "}
            <Link to="/admin/bookings" className="font-semibold text-cw-teal underline">
              Back to bookings
            </Link>
          </p>
        </Panel>
      </AdminShell>
    );
  }

  return (
    <AdminShell
      admin={admin}
      title={`Edit: ${booking.client.fullName}`}
      subtitle={`${booking.car.label} · ref ${booking.ref}`}
      actions={
        <Link
          to="/admin/bookings/$bookingId"
          params={{ bookingId: booking.id }}
          className="rounded-lg border border-cw-navy/15 bg-white px-3 py-1.5 text-[13px] font-semibold text-cw-navy transition-colors hover:border-cw-teal hover:text-cw-teal"
        >
          ‹ Back without saving
        </Link>
      }
    >
      {/* Keyed on the version, so "Reload" after someone else's change starts
          from what is actually stored. */}
      <EditForm key={booking.updatedAt} booking={booking} initialOptions={options} />
    </AdminShell>
  );
}

type PriceMode = "keep" | "standard" | "own";

function EditForm({
  booking,
  initialOptions,
}: {
  booking: BookingDetail;
  initialOptions: ManualBookingOptions;
}) {
  const router = useRouter();
  const [pickupDate, setPickupDate] = useState(booking.pickupDate);
  const [pickupTime, setPickupTime] = useState(formatTime(booking.pickupTime));
  const [returnDate, setReturnDate] = useState(booking.returnDate);
  const [returnTime, setReturnTime] = useState(formatTime(booking.returnTime));
  const [vehicleId, setVehicleId] = useState(booking.vehicle.id);
  const [guestName, setGuestName] = useState(booking.client.fullName);
  const [guestEmail, setGuestEmail] = useState(booking.client.email);
  const [guestPhone, setGuestPhone] = useState(booking.client.phone);
  const [guestCountry, setGuestCountry] = useState(booking.client.countryOfResidence ?? "");
  const [pickupLocation, setPickupLocation] = useState(booking.pickupLocation);
  const [returnLocation, setReturnLocation] = useState(booking.returnLocation);
  const [flightNumber, setFlightNumber] = useState(booking.flightNumber ?? "");
  const [specialRequests, setSpecialRequests] = useState(booking.specialRequests ?? "");
  const [adminNotes, setAdminNotes] = useState(booking.adminNotes ?? "");
  /** Null until chosen. Only required once the length or the car changed. */
  const [priceChoice, setPriceChoice] = useState<PriceMode | null>(null);
  const [ownAmount, setOwnAmount] = useState("");
  const [ownNote, setOwnNote] = useState(booking.priceOverride?.note ?? "");
  const [options, setOptions] = useState(initialOptions);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);

  const datesReady =
    DATE_RE.test(pickupDate) &&
    DATE_RE.test(returnDate) &&
    TIME_RE.test(pickupTime) &&
    TIME_RE.test(returnTime) &&
    `${returnDate}T${returnTime}` > `${pickupDate}T${pickupTime}`;

  // Re-ask the server which cars are free when the window moves.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    if (!datesReady) return;
    let current = true;
    setChecking(true);
    const timer = setTimeout(async () => {
      try {
        const next = await fetchManualBookingOptions({
          data: { pickupDate, pickupTime, returnDate, returnTime, excludeBookingId: booking.id },
        });
        if (current) setOptions(next.options);
      } catch (cause) {
        console.error(cause);
        if (current) setError("Could not check which cars are free. Try again.");
      } finally {
        if (current) setChecking(false);
      }
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [pickupDate, pickupTime, returnDate, returnTime, datesReady, booking.id]);

  const picked = options.listings
    .flatMap((listing) => listing.vehicles.map((vehicle) => ({ listing, vehicle })))
    .find((entry) => entry.vehicle.id === vehicleId);
  const taken = datesReady && !checking && picked?.vehicle.availability === "taken";

  const days = datesReady ? rentalDays(pickupDate, returnDate) : null;
  const basisChanged =
    days !== null && (days !== booking.days || picked?.listing.id !== booking.car.id);
  const priceMode: PriceMode | null = priceChoice ?? (basisChanged ? null : "keep");

  // The same rule the server applies: a monthly rental whose length changes is
  // no longer one flat month.
  const quote =
    picked && days !== null
      ? quoteRental({
          rentalType:
            booking.rentalType === "monthly" &&
            (days === booking.days || days === MONTHLY_PERIOD_DAYS)
              ? "monthly"
              : "daily",
          rates: picked.listing,
          pickupDate,
          returnDate,
        })
      : null;

  const ownCents = parseAmountToCents(ownAmount);
  const newTotal =
    priceMode === "keep"
      ? booking.totalCents
      : priceMode === "standard" && quote?.ok
        ? quote.quote.totalCents
        : priceMode === "own"
          ? ownCents
          : null;

  const problem = !datesReady
    ? "Enter a pickup and a return after it, both with a time."
    : checking
      ? "Checking which cars are free…"
      : taken
        ? `That car is already booked${picked?.vehicle.takenBy ? ` for ${picked.vehicle.takenBy}` : ""} over these dates. Pick another car or other dates.`
        : !pickupLocation.trim() || !returnLocation.trim()
          ? "Enter both the pickup and the return location."
          : priceMode === null
            ? "The length or the car changed. Choose the price below."
            : newTotal === null
              ? `Enter the custom price in ${CURRENCY_CODE}, more than zero.`
              : null;

  async function save() {
    if (busy || problem || priceMode === null) return;
    setBusy(true);
    setError(null);
    try {
      const result = await updateBooking({
        data: {
          bookingId: booking.id,
          expectedUpdatedAt: booking.updatedAt,
          vehicleId,
          pickupDate,
          pickupTime,
          returnDate,
          returnTime,
          pickupLocation,
          returnLocation,
          flightNumber: flightNumber.trim() || null,
          specialRequests: specialRequests.trim() || null,
          adminNotes: adminNotes.trim() || null,
          guest: {
            fullName: guestName,
            email: guestEmail,
            phone: guestPhone,
            country: guestCountry || null,
          },
          price:
            priceMode === "own"
              ? { mode: "own", totalCents: ownCents ?? 0, note: ownNote.trim() || null }
              : { mode: priceMode },
        },
      });
      if (!result.ok) {
        setError(result.message);
        setStale(result.reason === "stale");
        return;
      }
      setFlash(result.notice);
      await router.navigate({
        to: "/admin/bookings/$bookingId",
        params: { bookingId: booking.id },
      });
      await router.invalidate();
    } catch (cause) {
      console.error(cause);
      setError("Could not save the changes. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const priceOption = (mode: PriceMode, label: string, detail: string, disabled = false) => (
    <label
      className={`flex items-start gap-2 rounded-lg border px-3 py-2 ${
        priceMode === mode ? "border-cw-teal bg-cw-teal-soft/50" : "border-cw-navy/12"
      } ${disabled ? "opacity-55" : "cursor-pointer"}`}
    >
      <input
        type="radio"
        name="price"
        checked={priceMode === mode}
        disabled={disabled}
        onChange={() => {
          setPriceChoice(mode);
          setError(null);
        }}
        className="mt-0.5 accent-cw-teal"
      />
      <span>
        <span className="block text-[13px] font-semibold text-cw-navy">{label}</span>
        <span className="block text-[11px] text-cw-ink/60">{detail}</span>
      </span>
    </label>
  );

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Panel title="Dates and times" subtitle="Any time of day. Island time.">
          <div className="grid gap-3 px-4 py-4 sm:grid-cols-4">
            <label className="block">
              <span className={labelClass}>Pickup date</span>
              <input
                type="date"
                value={pickupDate}
                onChange={(e) => setPickupDate(e.target.value)}
                className={`mt-1 ${inputClass}`}
              />
            </label>
            <label className="block">
              <span className={labelClass}>Pickup time</span>
              <input
                type="time"
                value={pickupTime}
                onChange={(e) => setPickupTime(e.target.value)}
                className={`mt-1 ${inputClass}`}
              />
            </label>
            <label className="block">
              <span className={labelClass}>Return date</span>
              <input
                type="date"
                value={returnDate}
                min={pickupDate}
                onChange={(e) => setReturnDate(e.target.value)}
                className={`mt-1 ${inputClass}`}
              />
            </label>
            <label className="block">
              <span className={labelClass}>Return time</span>
              <input
                type="time"
                value={returnTime}
                onChange={(e) => setReturnTime(e.target.value)}
                className={`mt-1 ${inputClass}`}
              />
            </label>
          </div>
        </Panel>

        <Panel
          title="Car"
          subtitle="Checked against every other booking for these dates and times."
        >
          <VehiclePicker
            listings={options.listings}
            vehicleId={vehicleId}
            datesReady={datesReady}
            currentVehicleId={booking.vehicle.id}
            onPick={(id) => {
              setVehicleId(id);
              setError(null);
            }}
          />
        </Panel>

        <Panel
          title="Guest"
          subtitle={
            booking.client.otherBookings > 0
              ? `Changes here also show on this guest's ${booking.client.otherBookings} other booking(s).`
              : undefined
          }
        >
          <div className="grid gap-3 px-4 py-4 sm:grid-cols-2">
            <label className="block">
              <span className={labelClass}>Name</span>
              <input
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                className={`mt-1 ${inputClass}`}
              />
            </label>
            <label className="block">
              <span className={labelClass}>Email</span>
              <input
                type="email"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                className={`mt-1 ${inputClass}`}
              />
            </label>
            <label className="block">
              <span className={labelClass}>Phone</span>
              <input
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
                className={`mt-1 ${inputClass}`}
              />
            </label>
            <div>
              <label htmlFor="eb-country" className={labelClass}>
                Country
              </label>
              <div className="mt-1">
                <CountrySelect
                  id="eb-country"
                  value={guestCountry}
                  onChange={setGuestCountry}
                  inputClassName={inputClass}
                  placeholder="Country of residence"
                />
              </div>
            </div>
          </div>
        </Panel>

        <Panel title="Handover and notes">
          <div className="grid gap-3 px-4 py-4 sm:grid-cols-2">
            <LocationInput
              id="eb-pickup-location"
              label="Pickup location"
              value={pickupLocation}
              onChange={setPickupLocation}
            />
            <LocationInput
              id="eb-return-location"
              label="Return location"
              value={returnLocation}
              onChange={setReturnLocation}
            />
            <label className="block">
              <span className={labelClass}>Flight number</span>
              <input
                value={flightNumber}
                maxLength={20}
                onChange={(e) => setFlightNumber(e.target.value)}
                className={`mt-1 ${inputClass}`}
              />
            </label>
            <label className="block">
              <span className={labelClass}>Special requests</span>
              <textarea
                value={specialRequests}
                rows={2}
                maxLength={2000}
                onChange={(e) => setSpecialRequests(e.target.value)}
                className={`mt-1 resize-y ${inputClass}`}
              />
            </label>
            <label className="block sm:col-span-2">
              <span className={labelClass}>Internal notes</span>
              <textarea
                value={adminNotes}
                rows={4}
                maxLength={20000}
                onChange={(e) => setAdminNotes(e.target.value)}
                className={`mt-1 resize-y ${inputClass}`}
              />
              <span className="mt-1 block text-[11px] text-cw-ink/50">
                Staff only. A line saying what you changed is added when you save.
              </span>
            </label>
          </div>
        </Panel>
      </div>

      <div className="space-y-4">
        <Panel title="Price and save" className="lg:sticky lg:top-4">
          <div className="grid gap-3 px-4 py-4">
            <Field
              label="New dates"
              value={
                datesReady
                  ? `${formatDate(pickupDate)}, ${pickupTime} → ${formatDate(returnDate)}, ${returnTime} · ${days} ${days === 1 ? "day" : "days"}`
                  : null
              }
              hint={days !== null && days !== booking.days ? `Was ${booking.days} days` : undefined}
            />
            <Field
              label="Car"
              value={picked ? `${picked.listing.label} · ${picked.vehicle.label}` : null}
            />

            <fieldset className="grid gap-2">
              <legend className={`mb-1 ${labelClass}`}>Price</legend>
              {priceOption(
                "keep",
                `Keep ${formatMoney(booking.totalCents)}`,
                "The total that was agreed stays as it is.",
                basisChanged && quote !== null && !quote.ok && !booking.priceOverride,
              )}
              {priceOption(
                "standard",
                quote?.ok
                  ? `Price list: ${formatMoney(quote.quote.totalCents)}`
                  : "Price list: not available",
                quote?.ok
                  ? quote.quote.rentalType === "monthly"
                    ? "Flat monthly rate"
                    : `${formatMoney(quote.quote.rateCents)} × ${quote.quote.days} days, at today's rate`
                  : quote
                    ? ownPriceNeededMessage(quote)
                    : "Pick the dates first.",
                !quote?.ok,
              )}
              {priceOption("own", "Set own price", "Type the total for the whole rental.")}
            </fieldset>

            {priceMode === "own" && (
              <>
                <label className="block">
                  <span className={labelClass}>Total ({CURRENCY_CODE})</span>
                  <input
                    inputMode="decimal"
                    value={ownAmount}
                    onChange={(e) => setOwnAmount(e.target.value)}
                    placeholder="e.g. 450"
                    aria-invalid={ownAmount !== "" && ownCents === null}
                    className={`mt-1 ${inputClass}`}
                  />
                </label>
                <label className="block">
                  <span className={labelClass}>Note (optional)</span>
                  <textarea
                    value={ownNote}
                    rows={2}
                    maxLength={500}
                    onChange={(e) => setOwnNote(e.target.value)}
                    className={`mt-1 resize-y ${inputClass}`}
                  />
                </label>
              </>
            )}

            {problem && (
              <p
                role="status"
                className="rounded-lg bg-cw-yellow-soft px-3 py-2 text-[12px] text-[#8a6a04]"
              >
                {problem}
              </p>
            )}
            {error && (
              <p
                role="alert"
                className="rounded-lg bg-[#fdecec] px-3 py-2 text-[13px] font-semibold text-[#b3261e]"
              >
                {error}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <Button variant="primary" disabled={busy || problem !== null} onClick={save}>
                {busy ? "Saving…" : "Save changes"}
              </Button>
              {stale && <Button onClick={() => router.invalidate()}>Reload</Button>}
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}
