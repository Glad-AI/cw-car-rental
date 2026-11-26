import { createFileRoute } from "@tanstack/react-router";
import { SITE_URL } from "../lib/seo";

export const Route = createFileRoute("/robots.txt")({
  server: {
    handlers: {
      GET: async () => {
        const body = [
          "User-agent: *",
          "Allow: /",
          // The CRM. Every /admin route also sends `robots: noindex, nofollow`
          // in its head, which is what actually protects a page someone links
          // to directly — robots.txt is a request, not a control.
          "Disallow: /admin",
          "",
          // Always the production host, whichever alias served this file.
          `Sitemap: ${SITE_URL}/sitemap.xml`,
        ].join("\n");
        return new Response(body, {
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "public, max-age=86400",
          },
        });
      },
    },
  },
});
