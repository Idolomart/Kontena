// Cloudflare Pages Function for store share links (kontena.store/s/<store>).
// Link previews need the store's name, logo and description in the HTML, which the API Worker renders.
// Fetch that page and serve it from this address. If the API is unreachable, fall back to the plain redirect page.
export async function onRequest({ params, request, env }) {
  try {
    const r = await fetch(`https://api.kontena.store/s/${encodeURIComponent(params.slug)}`, { redirect: "manual" });
    if (r.status >= 200 && r.status < 400) {
      const h = new Headers(r.headers);
      h.set("cache-control", "public, max-age=300");
      return new Response(r.body, { status: r.status, headers: h });
    }
  } catch (e) { /* fall through */ }
  return env.ASSETS.fetch(new URL("/open-store", request.url));
}
