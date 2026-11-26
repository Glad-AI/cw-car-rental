import { createFileRoute } from "@tanstack/react-router";
import LegalDocumentPage from "../components/site/legal-document";
import { TERMS } from "../content/legal/terms";
import { pageHead, pageTitle } from "../lib/seo";

export const Route = createFileRoute("/terms")({
  head: () =>
    pageHead({
      title: pageTitle("Terms & Conditions"),
      description:
        "The General Rental Terms & Conditions that apply to every vehicle rental from CW Car Sales & Rental in Curaçao.",
      path: "/terms",
    }),
  component: () => <LegalDocumentPage doc={TERMS} />,
});
