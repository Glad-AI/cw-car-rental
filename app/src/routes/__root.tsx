import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { MotionConfig } from "framer-motion";

import appCss from "../styles.css?url";
import { reportHiggsfieldError } from "../lib/higgsfield-error-reporting";
import {
  GOOGLE_SITE_VERIFICATION,
  HOME_DESCRIPTION,
  HOME_TITLE,
  OG_IMAGE,
  SITE_NAME,
  absoluteUrl,
} from "../lib/seo";

import LenisProvider from "../components/site/lenis-provider";
import Cursor from "../components/site/cursor";
import Nav from "../components/site/nav";
import Footer from "../components/site/footer";

declare const __HF_DESIGN_INSPECTOR__: boolean;

/**
 * Tags every page shares. Each public route adds its own title, description,
 * og:url and canonical through pageHead() in src/lib/seo.ts; the title and
 * description here are the fallback for pages that set none (the 404).
 * Everything is server-rendered into the HTML, which is what crawlers read.
 */
function buildHead() {
  const ogImage = absoluteUrl(OG_IMAGE.path);
  return {
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: HOME_TITLE },
      { name: "description", content: HOME_DESCRIPTION },
      { name: "theme-color", content: "#118C8C" },
      { name: "google-site-verification", content: GOOGLE_SITE_VERIFICATION },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:locale", content: "en_US" },
      { property: "og:type", content: "website" },
      { property: "og:title", content: HOME_TITLE },
      { property: "og:description", content: HOME_DESCRIPTION },
      { property: "og:image", content: ogImage },
      { property: "og:image:width", content: String(OG_IMAGE.width) },
      { property: "og:image:height", content: String(OG_IMAGE.height) },
      { property: "og:image:alt", content: OG_IMAGE.alt },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: HOME_TITLE },
      { name: "twitter:description", content: HOME_DESCRIPTION },
      { name: "twitter:image", content: ogImage },
      { name: "twitter:image:alt", content: OG_IMAGE.alt },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      // From refs/cw-logo-source.png. The small favicons (ico, 32, 48) are the
      // CW letters alone, which stay legible at tab and search-result size;
      // Google wants a multiple of 48px, hence the 48. The 180/192/512 icons
      // carry the full logo with the car, where there is room for it.
      // The browser tab always gets the CW letters: the 192px full logo is no
      // longer offered as a tab icon (some browsers picked it over the small
      // ones); it stays in site.webmanifest for home screens. ?v=2 makes
      // browsers that saved the old tab icon fetch again.
      { rel: "icon", href: "/favicon.ico?v=2", sizes: "16x16 32x32 48x48" },
      { rel: "icon", href: "/favicon-32.png?v=2", sizes: "32x32", type: "image/png" },
      { rel: "icon", href: "/favicon-48.png?v=2", sizes: "48x48", type: "image/png" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
      { rel: "manifest", href: "/site.webmanifest" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" as const },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Montserrat:wght@600;700;800&family=Open+Sans:wght@400;600&display=swap",
      },
    ],
  };
}

function NotFoundComponent() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-cw-mint-soft px-6 text-center">
      <p className="font-display text-7xl font-extrabold tracking-tight text-cw-teal">404</p>
      <h1 className="mt-4 font-display text-2xl font-bold text-cw-navy">
        This road ends at the beach.
      </h1>
      <p className="mt-2 max-w-[40ch] text-cw-ink/80">
        The page you were driving to does not exist. Let's get you back on the coast road.
      </p>
      <Link
        to="/"
        className="mt-8 inline-flex items-center gap-2 rounded-xl bg-cw-teal px-6 py-3 font-display font-bold text-white transition-colors hover:bg-cw-teal-dark active:scale-[0.98]"
      >
        Back home
      </Link>
    </main>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportHiggsfieldError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-cw-mint-soft px-6 text-center">
      <h1 className="font-display text-2xl font-bold text-cw-navy">This page didn't load</h1>
      <p className="mt-2 max-w-[40ch] text-cw-ink/80">
        Something went wrong on our end. Try again, or head back home.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button
          onClick={() => {
            router.invalidate();
            reset();
          }}
          className="rounded-xl bg-cw-teal px-6 py-3 font-display font-bold text-white transition-colors hover:bg-cw-teal-dark active:scale-[0.98]"
        >
          Try again
        </button>
        <a
          href="/"
          className="rounded-xl border-2 border-cw-navy/20 px-6 py-3 font-display font-bold text-cw-navy transition-colors hover:border-cw-teal hover:text-cw-teal"
        >
          Go home
        </a>
      </div>
    </main>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => buildHead(),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" style={{ colorScheme: "light" }}>
      <head>
        <HeadContent />
      </head>
      <body className="bg-white font-body text-cw-ink">
        {children}
        <Scripts />
      </body>
    </html>
  );
}

/**
 * The CRM is a different product living in the same app. Everything below is
 * marketing chrome — the fixed public nav, the footer, the custom cursor and
 * Lenis smooth scrolling — and all of it is wrong for a back office: the nav
 * would cover the admin header, and hijacked scrolling makes a long table
 * genuinely unpleasant to use. /admin brings its own shell instead.
 */
function isAdminPath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const admin = isAdminPath(pathname);

  useEffect(() => {
    if (!__HF_DESIGN_INSPECTOR__) {
      return;
    }

    void import("../module/design-inspector/runtime")
      .then(({ installHiggsfieldDesignInspector }) => {
        installHiggsfieldDesignInspector();
      })
      .catch((error) => {
        reportHiggsfieldError(
          error instanceof Error ? error : new Error("Failed to load design inspector"),
          {
            boundary: "higgsfield_design_inspector_import",
          },
        );
      });
  }, []);

  if (admin) {
    return (
      <QueryClientProvider client={queryClient}>
        <MotionConfig reducedMotion="user">
          {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
          <Outlet />
        </MotionConfig>
      </QueryClientProvider>
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <LenisProvider>
          <Cursor />
          <Nav />
          {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
          <Outlet />
          <Footer />
        </LenisProvider>
      </MotionConfig>
    </QueryClientProvider>
  );
}
