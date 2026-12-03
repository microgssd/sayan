/**
 * Website availability guard, plain JavaScript helper for sites that already have their own middleware.js.
 * Save as lib/waas-guard.js, set WAAS_PORTAL_URL and WAAS_SITE_KEY in that project's environment, and call it
 * first thing in the site's middleware:
 *   import { waasGuard } from './lib/waas-guard';
 *   const blocked = await waasGuard(req); if (blocked) return blocked;
 * (and make the middleware's matcher cover every page: ['/((?!_next/static|_next/image|favicon.ico).*)'])
 *
 * While the site is suspended in your portal, every page shows the maintenance page ("Back soon"), served by your
 * portal so a redesign reaches every site at once. It never mentions payments. Returns HTTP 503, so search engines
 * keep the pages indexed. If the portal can't be reached, the site stays online (fails open).
 */
import { NextResponse } from 'next/server';

let cached = null;

async function lookup(host) {
  const portal = process.env.WAAS_PORTAL_URL?.replace(/\/$/, '');
  const key = process.env.WAAS_SITE_KEY;
  if (!portal || !key) return null;
  if (cached && Date.now() - cached.at < 60_000) return cached;
  try {
    const res = await fetch(`${portal}/api/waas/status/${key}`, { signal: AbortSignal.timeout(1500), cache: 'no-store' });
    if (res.ok) {
      const { status } = await res.json();
      let html = '';
      if (status === 'suspended') {
        try {
          const page = await fetch(`${portal}/api/waas/page/${key}?host=${encodeURIComponent(host)}`, { signal: AbortSignal.timeout(1500), cache: 'no-store' });
          if (page.ok) html = await page.text();
        } catch {
          /* use the built-in page below */
        }
      }
      cached = { status, html, at: Date.now() };
      return cached;
    }
  } catch {
    /* portal unreachable: keep the last answer briefly, then fail open */
  }
  return cached && Date.now() - cached.at < 10 * 60_000 ? cached : null;
}

/** Built-in copy of the "Back soon" page, used only if the portal page can't be fetched. */
function fallbackHtml(host) {
  const name = host.replace(/^www\./, '').replace(/[^a-z0-9.-]/gi, '') || 'This website';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Back soon</title><style>body{margin:0;min-height:100svh;display:grid;place-items:center;background:#0B0B14;color:#F1F5F9;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;text-align:center;padding:24px;background-image:radial-gradient(circle at 50% 55%,rgba(168,85,247,.3),transparent 60%)}p{margin:0}.k{color:#ACAFBA;font-size:12px;letter-spacing:.24em;text-transform:uppercase;margin-bottom:18px}h1{margin:0;font-size:clamp(52px,14vw,140px);font-weight:800;letter-spacing:-.04em;line-height:1.05}h1 span{color:#C084FC}.m{color:#ACAFBA;margin-top:20px;font-size:15px}</style></head><body><main><p class="k">${name}</p><h1>Back <span>soon</span></h1><p class="m">We’re making some careful improvements. Thank you for your patience.</p></main></body></html>`;
}

/** Returns a 503 response while the site is suspended, otherwise null. */
export async function waasGuard(req) {
  const host = req.headers.get('host') ?? req.nextUrl.hostname;
  const answer = await lookup(host);
  if (!answer || answer.status !== 'suspended') return null;
  const headers = { 'retry-after': '3600', 'cache-control': 'no-store' };
  if (req.nextUrl.pathname.startsWith('/api/')) return NextResponse.json({ error: 'This service is temporarily unavailable.' }, { status: 503, headers });
  return new NextResponse(answer.html || fallbackHtml(host), { status: 503, headers: { ...headers, 'content-type': 'text/html; charset=utf-8' } });
}
