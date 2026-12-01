/**
 * Website availability guard. Add this middleware to a client's Next.js project,
 * set WAAS_PORTAL_URL and WAAS_SITE_KEY in that project's environment, then redeploy.
 *
 * The portal administrator controls website suspension and restoration manually.
 * Subscription balances are tracked separately; this guard does not collect payments.
 * If the portal cannot be reached, the client's website stays online (fail open).
 */
import { NextResponse, type NextRequest } from 'next/server';

type Answer = { status: string; maintenanceMessage?: string; at: number };
let cached: Answer | null = null;

async function lookup(): Promise<Answer | null> {
  const portal = process.env.WAAS_PORTAL_URL?.replace(/\/$/, '');
  const key = process.env.WAAS_SITE_KEY;
  if (!portal || !key) return null;
  if (cached && Date.now() - cached.at < 60_000) return cached;
  try {
    const res = await fetch(portal + '/api/waas/status/' + key, { signal: AbortSignal.timeout(1500), cache: 'no-store' });
    if (res.ok) {
      const data = await res.json() as { status: string; maintenanceMessage?: string };
      cached = { status: data.status, maintenanceMessage: data.maintenanceMessage, at: Date.now() };
      return cached;
    }
  } catch {
    // Portal unreachable: keep the last known answer briefly, then fail open.
  }
  return cached && Date.now() - cached.at < 10 * 60_000 ? cached : null;
}

const escapeHtml = (value: string) => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

function maintenanceHtml(message?: string) {
  const safeMessage = escapeHtml(message || 'This website is temporarily unavailable. Please check back soon.');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Temporarily unavailable</title></head>' +
    '<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b14;color:#f1f5f9;font-family:system-ui;padding:24px;text-align:center">' +
    '<main style="max-width:440px"><div style="font-size:40px">🔧</div><h1>This website is temporarily unavailable</h1>' +
    '<p style="color:#acafba;line-height:1.6">' + safeMessage + '</p><p style="color:#6e6c8c;font-size:13px">Please check back soon.</p></main></body></html>';
}

export async function waasGuard(req: NextRequest): Promise<NextResponse | null> {
  const answer = await lookup();
  if (!answer || answer.status !== 'suspended') return null;
  const headers = { 'retry-after': '3600', 'cache-control': 'no-store' };
  if (req.nextUrl.pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'This service is temporarily unavailable.' }, { status: 503, headers });
  }
  return new NextResponse(maintenanceHtml(answer.maintenanceMessage), { status: 503, headers: { ...headers, 'content-type': 'text/html; charset=utf-8' } });
}

export async function middleware(req: NextRequest) {
  return (await waasGuard(req)) ?? NextResponse.next();
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };
