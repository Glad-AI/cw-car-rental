import { createFileRoute } from "@tanstack/react-router";
import { HOME_DESCRIPTION, HOME_TITLE, autoRentalJsonLd, pageHead } from "../lib/seo";
import Hero from "../components/hero/hero";
import FleetSection from "../components/landing/fleet-section";
import ValuesStack from "../components/landing/values-stack";
import Testimonials from "../components/landing/testimonials";
import FounderTeaser from "../components/landing/founder-teaser";

export const Route = createFileRoute("/")({
  head: () => {
    const head = pageHead({ title: HOME_TITLE, description: HOME_DESCRIPTION, path: "/" });
    // `script:ld+json` is TanStack's own meta form: it is rendered into the
    // server HTML's <head> as an escaped JSON-LD script. The public type for
    // meta entries does not list it yet, hence the cast.
    const jsonLd = { "script:ld+json": autoRentalJsonLd() } as unknown as (typeof head.meta)[number];
    return { ...head, meta: [...head.meta, jsonLd] };
  },
  component: Index,
});

function Index() {
  return (
    <main>
      <Hero />
      <FleetSection />
      <ValuesStack />
      <Testimonials />
      <FounderTeaser />
    </main>
  );
}
