import { connectDB } from '@/lib/db';
import { cleanHost, maintenancePageHtml } from '@/lib/maintenance-html';
import { Subscription } from '@/lib/models/Subscription';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * The maintenance page for one client website, served from your portal so a redesign reaches every site at once.
 * The site's guard fetches it while the site is suspended. Name shown: the "Name shown to visitors" you set,
 * else the website address you saved, else the domain the visitor is on (`?host=`).
 */
export async function GET(req: Request, { params }: { params: { key: string } }) {
  if (!/^[\w-]{20,40}$/.test(params.key)) return new Response('Not found', { status: 404 });
  await connectDB();
  const sub: any = await Subscription.findOne({ siteKey: params.key }).select('displayName siteUrl maintenanceMessage').lean();
  if (!sub) return new Response('Not found', { status: 404 });
  const host = new URL(req.url).searchParams.get('host');
  const name = (sub.displayName ?? '').trim() || cleanHost(sub.siteUrl) || cleanHost(host) || 'This website';
  return new Response(maintenancePageHtml({ name, message: sub.maintenanceMessage }), {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, s-maxage=60, stale-while-revalidate=300', 'x-robots-tag': 'noindex' },
  });
}
