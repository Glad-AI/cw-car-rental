/**
 * Search and social metadata: the single source for page titles, descriptions,
 * the canonical origin and the share image. Every public route builds its head
 * through `pageHead`, so the title pattern and the og/twitter tags stay in step.
 *
 * Only claim what the site already says elsewhere. A description is a promise
 * in a search result, held to the same rule as the copy in src/content.
 */
import { BUSINESS_NAME, CONTACT } from "../content/brand";

/** The production origin. Canonicals and og:url always point here, whichever
 *  host (preview, vercel.app alias) actually served the page. */
export const SITE_URL = "https://www.cw-carrental.com";

export const SITE_NAME = BUSINESS_NAME;

/** Google Search Console ownership token (HTML tag method). Must stay
 *  byte-for-byte as Search Console issued it, or verification is lost. */
export const GOOGLE_SITE_VERIFICATION = "YiPUBPQO6RoNcfDW74Lbwv6MYa8e0mrMdWvthy9jJmg";

/** 1200x630, made from refs/cw_og.png. */
export const OG_IMAGE = {
  path: "/assets/head/og-1200x630.jpg",
  width: 1200,
  height: 630,
  alt: "CW: a red car under a palm tree by the sea. The island is yours.",
};

export const HOME_TITLE = `${SITE_NAME} | Car Rental in Curaçao`;

export const HOME_DESCRIPTION =
  "Rent a car in Curaçao with CW Car Sales & Rental. Quality cars, honest service, every car insured, booking in two minutes. Book online.";

/** "About | CW Car Sales & Rental" */
export function pageTitle(page: string): string {
  return `${page} | ${SITE_NAME}`;
}

export function absoluteUrl(path: string): string {
  return path === "/" ? `${SITE_URL}/` : `${SITE_URL}${path}`;
}

/** Per-page tags. The root route supplies the shared ones (site name, locale,
 *  image, icons); TanStack lets a deeper route's meta replace the root's by
 *  `name`/`property`, so these win on their own page. Links are NOT deduped,
 *  which is why the canonical lives here and never in the root. */
export function pageHead({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}) {
  const url = absoluteUrl(path);
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:url", content: url },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
    ],
    links: [{ rel: "canonical", href: url }],
  };
}

/**
 * AutoRental structured data for the home page, read from CONTACT so the phone
 * and email can never drift from the footer. Deliberately no rating, review or
 * opening hours: nothing here that the business has not confirmed.
 */
export function autoRentalJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "AutoRental",
    "@id": `${SITE_URL}/#business`,
    name: SITE_NAME,
    url: `${SITE_URL}/`,
    telephone: CONTACT.whatsapp,
    email: CONTACT.email,
    image: absoluteUrl(OG_IMAGE.path),
    logo: absoluteUrl("/icon-512.png"),
    address: {
      "@type": "PostalAddress",
      addressLocality: "Willemstad",
      addressCountry: "CW",
    },
    areaServed: { "@type": "Country", name: "Curaçao" },
    sameAs: [CONTACT.instagram],
  };
}
