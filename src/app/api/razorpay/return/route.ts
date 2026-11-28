export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const site = () => (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '');
const go = (path: string) => new Response(null, { status: 303, headers: { Location: `${site()}${path}` } });

/**
 * Razorpay sends the customer back here after the payment window (a POST with the payment details).
 * Nothing in the request is trusted: it only decides where to send them. The page they land on asks Razorpay itself
 * whether the payment really happened.
 */
function route(params: URLSearchParams) {
  const what = params.get('for');
  const ref = params.get('ref') ?? '';
  const order = params.get('order') ?? '';
  if (what === 'autopay' && /^[a-f\d]{24}$/i.test(ref)) return go(`/portal?autopay=${ref}`);
  if (what === 'paid' && /^order_[A-Za-z0-9]{6,40}$/.test(ref)) return go(`/portal?paid=${ref}`);
  if (what === 'pay' && /^[\w-]{20,40}$/.test(ref) && /^order_[A-Za-z0-9]{6,40}$/.test(order)) return go(`/pay/${ref}?order=${order}`);
  return go('/');
}

export async function POST(req: Request) {
  return route(new URL(req.url).searchParams);
}
export async function GET(req: Request) {
  return route(new URL(req.url).searchParams);
}
