import { createFileRoute } from "@tanstack/react-router";
import { HOME_DESCRIPTION, HOME_TITLE, pageHead } from "../lib/seo";
import Hero from "../components/hero/hero";
import FleetSection from "../components/landing/fleet-section";
import ValuesStack from "../components/landing/values-stack";
import Testimonials from "../components/landing/testimonials";
import FounderTeaser from "../components/landing/founder-teaser";

export const Route = createFileRoute("/")({
  head: () => pageHead({ title: HOME_TITLE, description: HOME_DESCRIPTION, path: "/" }),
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
