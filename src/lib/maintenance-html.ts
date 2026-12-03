/**
 * The page a client's website shows while it is suspended ("Back ✦ soon").
 * Deliberately neutral: it reads as routine maintenance and never mentions payments, plans or accounts.
 * Self-contained HTML (only the two web fonts load from Google), so it works on any client site.
 */

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const DEFAULT_MAINTENANCE_MESSAGE = 'We’re making some careful improvements. Thank you for your patience.';

/** "www.bojassportsagency.com" → "bojassportsagency.com"; anything that isn't a plain host name → ''. */
export function cleanHost(input: string | null | undefined) {
  let h = (input ?? '').trim().toLowerCase();
  try {
    if (/^https?:\/\//.test(h)) h = new URL(h).hostname;
  } catch {
    return '';
  }
  h = h.replace(/:\d+$/, '').replace(/^www\./, '');
  return /^[a-z0-9.-]{3,253}$/.test(h) && h.includes('.') ? h : '';
}

export function maintenancePageHtml(opts: { name: string; message?: string }) {
  const name = esc(opts.name.trim() || 'This website');
  const message = esc(opts.message?.trim() || DEFAULT_MAINTENANCE_MESSAGE);
  const spark =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0c.6 6.6 5.4 11.4 12 12-6.6.6-11.4 5.4-12 12-.6-6.6-5.4-11.4-12-12C6.6 11.4 11.4 6.6 12 0Z" fill="#A855F7"/></svg>';
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<meta name="theme-color" content="#0B0B14">
<title>${name} · Back soon</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,800&family=Plus+Jakarta+Sans:wght@400;500&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box}
html,body{margin:0;height:100%}
body{min-height:100svh;display:grid;place-items:center;background:#0B0B14;color:#F1F5F9;font-family:'Plus Jakarta Sans',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;overflow:hidden;padding:32px 20px;text-align:center}
.glow{position:fixed;width:min(720px,120vw);aspect-ratio:1;left:50%;top:55%;translate:-50% -50%;border-radius:50%;background:radial-gradient(circle,rgba(168,85,247,.34),rgba(168,85,247,.08) 45%,transparent 68%);animation:drift 14s ease-in-out infinite;pointer-events:none}
.grain{position:fixed;inset:0;background-image:radial-gradient(rgba(192,132,252,.16) 1px,transparent 1.4px);background-size:34px 34px;mask-image:radial-gradient(ellipse at center,#000 10%,transparent 70%);-webkit-mask-image:radial-gradient(ellipse at center,#000 10%,transparent 70%);pointer-events:none}
main{position:relative;max-width:900px}
.kicker{margin:0 0 20px;color:#ACAFBA;font-size:12px;letter-spacing:.24em;text-transform:uppercase;animation:up .9s both}
h1{display:flex;align-items:center;justify-content:center;gap:.12em;margin:0;font-family:'Bricolage Grotesque','Plus Jakarta Sans',system-ui,sans-serif;font-weight:800;font-size:clamp(56px,15vw,150px);line-height:1.05;letter-spacing:-.04em;white-space:nowrap}
h1 .a{animation:inl 1.1s .15s cubic-bezier(.22,1,.36,1) both}
h1 .b{color:#C084FC;animation:inr 1.1s .15s cubic-bezier(.22,1,.36,1) both}
h1 .s{display:inline-grid;width:.5em;height:.5em;animation:pop .9s .75s cubic-bezier(.3,1.5,.5,1) both}
h1 .s svg{width:100%;height:100%;animation:spin 9s linear 1.6s infinite;filter:drop-shadow(0 0 18px rgba(168,85,247,.55))}
p.msg{margin:22px auto 0;max-width:420px;color:#ACAFBA;font-size:15px;line-height:1.65;animation:up .9s .55s both}
.dots{display:flex;justify-content:center;gap:8px;margin-top:30px;animation:up .9s .7s both}
.dots i{width:7px;height:7px;border-radius:50%;background:#A855F7;animation:blip 1.4s ease-in-out infinite}
.dots i:nth-child(2){animation-delay:.18s}.dots i:nth-child(3){animation-delay:.36s}
@keyframes up{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
@keyframes inl{from{opacity:0;transform:translateX(-.35em)}to{opacity:1;transform:none}}
@keyframes inr{from{opacity:0;transform:translateX(.35em)}to{opacity:1;transform:none}}
@keyframes pop{from{opacity:0;transform:scale(0) rotate(-180deg)}to{opacity:1;transform:none}}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes blip{0%,100%{opacity:.25;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}
@keyframes drift{0%,100%{translate:-50% -50%}50%{translate:-46% -54%}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important}}
</style>
</head>
<body>
<div class="glow" aria-hidden="true"></div><div class="grain" aria-hidden="true"></div>
<main>
<p class="kicker">${name}</p>
<h1 aria-label="Back soon"><span class="a">Back</span><span class="s">${spark}</span><span class="b">soon</span></h1>
<p class="msg">${message}</p>
<div class="dots" aria-hidden="true"><i></i><i></i><i></i></div>
</main>
<script>setTimeout(function(){location.reload()},120000)</script>
</body></html>`;
}
