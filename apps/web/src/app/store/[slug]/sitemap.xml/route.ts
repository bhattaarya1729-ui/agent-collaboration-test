import { api, ApiError } from "@/lib/api";
import { SITE_URL } from "@/lib/seo";

export const dynamic = "force-dynamic";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Per-store sitemap: /store/<slug>/sitemap.xml
 * No public "list all stores" endpoint exists (and shouldn't), so each
 * storefront carries its own. Published products only (backend-enforced),
 * pageSize capped at the contracted max of 100, 50 pages = 5,000 products.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const origin = SITE_URL ?? new URL(req.url).origin;
  try {
    await api.publicStore(slug); // 404 for unknown/unpublished store
  } catch (err) {
    if (err instanceof ApiError && err.status === 404)
      return new Response("Not found", { status: 404 });
    throw err;
  }
  const urls: { loc: string; lastmod?: string }[] = [
    { loc: `${origin}/store/${slug}` },
  ];
  for (let page = 1; page <= 50; page++) {
    const { products, pagination } = await api.publicProducts(slug, {
      page,
      pageSize: 100,
    });
    for (const p of products)
      urls.push({
        loc: `${origin}/store/${slug}/products/${p.id}`,
        lastmod: p.updatedAt,
      });
    if (page >= pagination.totalPages) break;
  }
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls
      .map(
        (u) =>
          `  <url><loc>${esc(u.loc)}</loc>` +
          (u.lastmod ? `<lastmod>${esc(u.lastmod)}</lastmod>` : "") +
          `</url>`,
      )
      .join("\n") +
    `\n</urlset>\n`;
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
