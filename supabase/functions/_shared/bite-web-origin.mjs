// Set BITE_VERIFIED_PAGES_ORIGIN server-side only after proving control of the project.
// Neither the HTTP Host, forwarding headers nor request JSON select a return site.
export const LEGACY_ORIGIN = "https://gauravjoshi2999.github.io";

export function pagesOrigin(value) {
  if (typeof value !== "string" || value === "https://bite-h01-qa.pages.dev") return null;
  return /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.pages\.dev$/.test(value) ? value : null;
}

export function webOrigin(request, configured) {
  const origin = request.headers.get("origin");
  // Preserve non-browser callers. All existing authentication checks still apply.
  if (origin === null || origin === LEGACY_ORIGIN) return LEGACY_ORIGIN;
  return origin === pagesOrigin(configured) ? origin : null;
}

export function rejectOrigin() {
  return Response.json({error:"Origin not allowed"}, {
    status:403, headers:{"Vary":"Origin", "Cache-Control":"no-store"}
  });
}
