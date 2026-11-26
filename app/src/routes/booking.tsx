import { createFileRoute } from "@tanstack/react-router";
import BookingWizard from "../components/booking/wizard";
import { MIN_RENTAL_DAYS } from "../lib/booking/rental";
import { MIN_AGE_NOTE, PAPERWORK_NOTE } from "../content/rental-info";
import { CURRENCY_CODE } from "../lib/money";
import { pageHead, pageTitle } from "../lib/seo";

interface BookingSearch {
  car?: string;
}

export const Route = createFileRoute("/booking")({
  validateSearch: (search: Record<string, unknown>): BookingSearch => ({
    car: typeof search.car === "string" ? search.car : undefined,
  }),
  head: () =>
    pageHead({
      title: pageTitle("Book a Car"),
      description:
        "Pick your dates, pick your car, and CW meets you with the keys anywhere in Curaçao. Booking a rental car online takes two minutes.",
      path: "/booking",
    }),
  component: BookingPage,
});

function BookingPage() {
  const { car } = Route.useSearch();
  return (
    <main className="min-h-dvh bg-[#f5f8f8] pt-[72px]">
      <div className="mx-auto max-w-[1160px] px-5 pb-24 pt-12 md:px-8 md:pt-16">
        <h1 className="text-center font-display text-[clamp(1.9rem,3.4vw,2.8rem)] font-extrabold tracking-tight text-cw-navy">
          Book your car
        </h1>
        <p className="mx-auto mt-3 max-w-[44ch] text-center text-[15px] leading-relaxed text-cw-ink/75">
          {PAPERWORK_NOTE}
        </p>
        {/* The price rules a guest needs BEFORE they start picking days: what
            currency, the shortest rental we take, and the minimum age. */}
        <p className="mx-auto mt-4 max-w-[62ch] rounded-xl bg-white px-5 py-3 text-center text-sm leading-relaxed text-cw-ink/80 shadow-[0_2px_10px_rgba(2,48,71,0.06)]">
          <span className="font-semibold text-cw-navy">
            All prices in {CURRENCY_CODE}. Minimum rental {MIN_RENTAL_DAYS} days. {MIN_AGE_NOTE}.
          </span>{" "}
Renting for a month? Pick the flat monthly rate on the first step.
        </p>
        <div className="mt-10">
          <BookingWizard initialCarId={car} />
        </div>
      </div>
    </main>
  );
}
