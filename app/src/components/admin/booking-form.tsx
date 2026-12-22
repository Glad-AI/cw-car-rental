/**
 * The fields the "new booking" and "edit booking" screens share, so a car, an
 * address or an amount is entered the same way on both.
 */
import { LOCATION_HELPER, PICKUP_LOCATIONS } from "../../content/brand";
import { VEHICLE_STATUS_LABEL } from "../../lib/admin/fleet";
import { formatDateShort, formatMoney } from "../../lib/admin/format";
import type { ManualBookingListing, ManualBookingVehicle } from "../../lib/admin/types";

export const inputClass =
  "w-full rounded-lg border border-cw-navy/15 bg-white px-3 py-2 text-[13px] text-cw-ink outline-none transition-colors focus:border-cw-teal focus:ring-2 focus:ring-cw-teal/20";

export const labelClass = "text-[11px] font-semibold uppercase tracking-[0.08em] text-cw-ink/50";

/** Why a car cannot be picked, said plainly. "Already out with Marisol until the
 *  8th" and "in the shop" both stop the assignment and mean entirely different
 *  things to whoever is on the phone. */
function VehicleNote({ vehicle }: { vehicle: ManualBookingVehicle }) {
  if (vehicle.availability === null) {
    return <span className="text-[11px] text-cw-ink/40">Pick dates to check</span>;
  }
  if (vehicle.availability === "off_road") {
    return (
      <span className="text-[11px] font-semibold text-[#b3261e]">
        {VEHICLE_STATUS_LABEL[vehicle.status]}
      </span>
    );
  }
  if (vehicle.availability === "taken") {
    return (
      <span className="text-[11px] text-[#a3572a]">
        With {vehicle.takenBy ?? "a guest"}
        {vehicle.takenUntil ? ` until ${formatDateShort(vehicle.takenUntil)}` : ""}
      </span>
    );
  }
  return <span className="text-[11px] font-semibold text-[#1a7a45]">Free for these dates</span>;
}

/**
 * "450", "450.5" or "1,250.00" → integer cents, or null for anything that is
 * not a positive amount with at most two decimals. Strict on purpose: a price
 * box that quietly turns "45o" into 45 is how a booking ends up ten times off.
 */
export function parseAmountToCents(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(cleaned)) return null;
  const cents = Math.round(Number(cleaned) * 100);
  return cents > 0 ? cents : null;
}

/** A free-text address with the usual answers as quick-fill chips, the same
 *  shape the public wizard uses. Whatever is in the box is what is saved. */
export function LocationInput({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`mt-1 ${inputClass}`}
      />
      <span className="mt-1 block text-[11px] text-cw-ink/50">{LOCATION_HELPER}</span>
      <span className="mt-1.5 flex flex-wrap gap-1.5">
        {PICKUP_LOCATIONS.map((l) => (
          <button
            key={l.id}
            type="button"
            onClick={() => {
              onChange(l.fill);
              document.getElementById(id)?.focus();
            }}
            className="rounded-full border border-cw-navy/15 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-cw-ink/70 transition-colors hover:border-cw-teal hover:text-cw-teal"
          >
            {l.chip}
          </button>
        ))}
      </span>
    </div>
  );
}

/** Every physical car under its listing, with whether it can be picked. */
export function VehiclePicker({
  listings,
  vehicleId,
  datesReady,
  currentVehicleId = null,
  onPick,
}: {
  listings: ManualBookingListing[];
  vehicleId: string | null;
  datesReady: boolean;
  /** When editing: the car the booking already has. Off the road or not, it can
   *  always be kept. */
  currentVehicleId?: string | null;
  onPick: (vehicleId: string) => void;
}) {
  return (
    <div className="space-y-3 px-4 py-4">
      {listings.map((listing) => (
        <div key={listing.id}>
          <p className="flex flex-wrap items-baseline gap-x-2 text-[12px] font-semibold text-cw-navy">
            {listing.label}
            <span className="text-[11px] font-normal text-cw-ink/50">
              {formatMoney(listing.dailyRateCents)} / day
              {listing.monthlyRateCents > 0
                ? ` · ${formatMoney(listing.monthlyRateCents)} / month`
                : " · not offered monthly"}
            </span>
          </p>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
            {listing.vehicles.map((vehicle) => {
              const isCurrent = vehicle.id === currentVehicleId;
              const active = vehicleId === vehicle.id;
              return (
                <button
                  key={vehicle.id}
                  type="button"
                  disabled={datesReady && vehicle.availability !== "free" && !isCurrent}
                  onClick={() => onPick(vehicle.id)}
                  aria-pressed={active}
                  className={`rounded-lg border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${
                    active
                      ? "border-cw-teal bg-cw-teal-soft/70"
                      : "border-cw-navy/12 bg-white hover:border-cw-teal/50"
                  }`}
                >
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[13px] font-semibold text-cw-navy">{vehicle.label}</span>
                    {!vehicle.isPubliclyVisible && (
                      <span className="rounded bg-cw-navy/8 px-1 text-[10px] font-bold uppercase tracking-[0.04em] text-cw-navy/60">
                        Backup
                      </span>
                    )}
                    {isCurrent && <span className="text-[11px] text-cw-ink/50">current car</span>}
                  </span>
                  <span className="mt-0.5 block">
                    <VehicleNote vehicle={vehicle} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
