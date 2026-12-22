/**
 * Cancel and delete, each behind a dialog that says exactly what will happen.
 *
 * They are different things and are worded that way: cancelling is an ordinary
 * event that keeps the record, deleting erases it together with any record of
 * money received. The delete dialog therefore names the payments, and sends the
 * number it named so the server can refuse if that is no longer true.
 */
import { useRouter } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

import { cancelBookingById, deleteBookingById } from "../../lib/api/admin.functions";
import { setFlash } from "../../lib/admin/flash";
import { formatMoneyExact } from "../../lib/admin/format";
import type { BookingDetail, BookingLedger } from "../../lib/admin/types";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "./ui";

function ConfirmDialog({
  trigger,
  title,
  children,
  confirmLabel,
  keepLabel,
  onConfirm,
}: {
  trigger: string;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  keepLabel: string;
  /** Resolves to an error message to show, or null when it is done. */
  onConfirm: () => Promise<string | null>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const message = await onConfirm();
      if (message) setError(message);
      else setOpen(false);
    } catch (cause) {
      console.error(cause);
      setError("That did not go through. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        variant="danger"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        {trigger}
      </Button>
      <AlertDialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <AlertDialogContent className="bg-white text-cw-ink">
          <AlertDialogTitle className="font-display text-[18px] font-extrabold text-cw-navy">
            {title}
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2.5 text-[13px] leading-relaxed text-cw-ink/80">{children}</div>
          </AlertDialogDescription>
          {error && (
            <p role="alert" className="text-[13px] font-semibold text-[#b3261e]">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button disabled={busy} onClick={() => setOpen(false)}>
              {keepLabel}
            </Button>
            <Button variant="danger" disabled={busy} onClick={confirm}>
              {busy ? "Working…" : confirmLabel}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function CancelBookingButton({
  booking,
  ledger,
}: {
  booking: BookingDetail;
  ledger: BookingLedger | null;
}) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger="Cancel booking"
      title={`Cancel the booking for ${booking.client.fullName}?`}
      confirmLabel="Yes, cancel it"
      keepLabel="Keep the booking"
      onConfirm={async () => {
        const result = await cancelBookingById({ data: { bookingId: booking.id } });
        if (!result.ok) return result.message;
        await router.invalidate();
        return null;
      }}
    >
      <p>
        {booking.car.label} ({booking.vehicle.label}) becomes free for these dates right away. The
        booking stays on file, marked Cancelled, and no longer counts as revenue.
      </p>
      {ledger && ledger.netCents > 0 && (
        <p>
          {formatMoneyExact(ledger.netCents)} was collected on it. That record is kept. If you give
          the money back, record the refund under Payments.
        </p>
      )}
      <p>A cancelled booking cannot be reopened. The guest is not emailed.</p>
    </ConfirmDialog>
  );
}

export function DeleteBookingButton({
  booking,
  ledger,
}: {
  booking: BookingDetail;
  ledger: BookingLedger | null;
}) {
  const router = useRouter();
  const [deleteClient, setDeleteClient] = useState(false);
  const payments = ledger?.entries.length ?? 0;
  const orphan = booking.client.otherBookings === 0;

  return (
    <ConfirmDialog
      trigger="Delete booking"
      title="Are you sure?"
      confirmLabel="Yes, delete for good"
      keepLabel="Keep the booking"
      onConfirm={async () => {
        const result = await deleteBookingById({
          data: {
            bookingId: booking.id,
            expectedPayments: payments,
            deleteClient: orphan && deleteClient,
          },
        });
        if (!result.ok) return result.message;
        setFlash(result.message);
        await router.navigate({ to: "/admin/bookings" });
        return null;
      }}
    >
      <p>
        This deletes the booking for {booking.client.fullName} (ref {booking.ref}) completely.{" "}
        <strong className="text-[#b3261e]">It cannot be undone.</strong>
      </p>
      {payments > 0 && (
        <p className="rounded-lg bg-[#fdecec] px-3 py-2 text-[#b3261e]">
          <strong>It has {plural(payments, "payment record")}</strong>, with{" "}
          {formatMoneyExact(ledger?.netCents ?? 0)} collected. Payments are your ledger of money
          received, and they will be deleted with the booking. To keep them, cancel the booking
          instead.
        </p>
      )}
      {orphan ? (
        <label className="flex cursor-pointer items-start gap-2">
          <input
            type="checkbox"
            checked={deleteClient}
            onChange={(e) => setDeleteClient(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-cw-teal"
          />
          <span>
            Also delete the guest record
            {booking.client.hasLicensePhoto ? " and licence photo" : ""}. This guest has no other
            bookings.
          </span>
        </label>
      ) : (
        <p>
          The guest record is kept: they have{" "}
          {plural(booking.client.otherBookings, "other booking")}.
        </p>
      )}
    </ConfirmDialog>
  );
}
