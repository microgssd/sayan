'use client';

import Image from 'next/image';
import { motion, useReducedMotion, useScroll } from 'framer-motion';
import { ArrowUpRight, Eye, Github, Quote } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { PublicProject } from '@/lib/types';
import { useI18n } from '../i18n';
import { useLocalizedProjects } from '../use-localized';
import { cn, initials } from '@/lib/utils';

const ease = [0.22, 1, 0.36, 1] as const;

/** How far into a project's stretch of scrolling its anchor sits: the glass is full and the text is in. */
const ANCHOR_AT = 0.62;

/**
 * Where a project lives on screen. Used by the hero pills and the gallery.
 * Each project has an invisible anchor inside the pinned section, placed at the scroll
 * position where that project's glass is full, so a jump lands on the finished state.
 */
export function caseTarget(id: string): { selector: string; offset: number; after?: () => void } {
  return { selector: `#case-${id}`, offset: 0 };
}

export function Work({ projects: raw }: { projects: PublicProject[] }) {
  const projects = useLocalizedProjects(raw);
  const { t, fmt } = useI18n();

  return (
    <section id="work" className="relative px-3 pb-10 sm:px-5 md:pb-24">
      <div className="mx-auto flex max-w-7xl flex-wrap items-end justify-between gap-6 px-2 pb-4 pt-10 sm:px-3 md:pb-6">
        <motion.h2
          initial={{ opacity: 0, y: 40 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-15%' }}
          transition={{ duration: 0.9, ease }}
          className="text-[clamp(2.6rem,7vw,6.5rem)] font-extrabold leading-[0.92] tracking-[-0.05em]"
        >
          {t.work.title}
        </motion.h2>
        <p className="max-w-sm text-muted">
          {projects.length === 0 ? t.work.none : projects.length === 1 ? t.work.countOne : fmt(t.work.countMany, { n: projects.length })}
        </p>
      </div>

      {projects.length === 0 ? (
        <div className="mx-auto max-w-7xl rounded-[28px] border border-dashed border-line p-14 text-center text-muted">{t.work.empty}</div>
      ) : (
        <LiquidWork projects={projects} />
      )}
    </section>
  );
}

/* ---------------- Liquid fill: the section pins while each project pours in ---------------- */

const cl = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const SVG_NS = 'http://www.w3.org/2000/svg';

type PanelEls = {
  numRect: SVGRectElement | null;
  status: HTMLElement | null;
  letters: HTMLElement[];
  outcome: HTMLElement | null;
  fades: HTMLElement[];
};

function LiquidWork({ projects }: { projects: PublicProject[] }) {
  const n = projects.length;
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const reduced = useReducedMotion() ?? false;
  const { t } = useI18n();

  const track = useRef<HTMLDivElement>(null);
  const glass = useRef<HTMLAnchorElement>(null);
  const tiltBox = useRef<HTMLDivElement>(null);
  const revs = useRef<(HTMLDivElement | null)[]>([]);
  const shots = useRef<(HTMLDivElement | null)[]>([]);
  const tints = useRef<(HTMLDivElement | null)[]>([]);
  const panels = useRef<(HTMLDivElement | null)[]>([]);
  const vials = useRef<(HTMLSpanElement | null)[]>([]);
  const bar = useRef<HTMLSpanElement>(null);
  const back = useRef<SVGPathElement>(null);
  const band = useRef<SVGPathElement>(null);
  const line = useRef<SVGPathElement>(null);
  const stream = useRef<SVGPathElement>(null);
  const dropsG = useRef<SVGGElement>(null);
  const bubG = useRef<SVGGElement>(null);
  const sheen = useRef<HTMLDivElement>(null);
  const pointer = useRef({ x: 0.5, y: 0.5, target: 0, mouse: false });

  const [active, setActive] = useState(0);
  const { scrollYProgress } = useScroll({ target: track, offset: ['start start', 'end end'] });

  useEffect(() => {
    const root = track.current;
    if (!root) return;

    // Particle pools, made once and only moved afterwards.
    const mk = (parent: SVGGElement | null, attrs: Record<string, string>) => {
      const e = document.createElementNS(SVG_NS, 'circle');
      for (const k in attrs) e.setAttribute(k, attrs[k]!);
      parent?.appendChild(e);
      return e;
    };
    const bubbles = Array.from({ length: 16 }, () => ({
      x: 8 + Math.random() * 84,
      s: 0.25 + Math.random() * 0.9,
      r: 0.35 + Math.random() * 1.1,
      o: Math.random(),
      el: mk(bubG.current, { fill: 'none', 'stroke-width': '0.25', r: '0' }),
    }));
    const drops = Array.from({ length: 36 }, () => ({ x: 0, y: 0, vx: 0, vy: 0, r: 0, l: 0, el: mk(dropsG.current, { r: '0' }) }));
    let dropIdx = 0;

    let cur = -1;
    let els: PanelEls = { numRect: null, status: null, letters: [], outcome: null, fades: [] };
    const grab = (i: number): PanelEls => {
      const p = panels.current[i];
      return {
        numRect: p?.querySelector('[data-num]') ?? null,
        status: p?.querySelector('[data-status]') ?? null,
        letters: p ? [...p.querySelectorAll<HTMLElement>('[data-l]')] : [],
        outcome: p?.querySelector('[data-outcome]') ?? null,
        fades: p ? [...p.querySelectorAll<HTMLElement>('[data-fade]')] : [],
      };
    };

    let hover = 0;
    const surface = (level: number, ph: number, amp: number, off: number, pts: number) => {
      const { x: mx, } = pointer.current;
      const y0 = 100 - level;
      const out: [number, number][] = [];
      for (let k = 0; k <= pts; k++) {
        const x = (k / pts) * 100;
        const rip = hover * 3.2 * Math.exp(-Math.pow((x - mx * 100) / 9, 2)) * Math.sin(ph * 3 - k * 0.6);
        out.push([x, y0 + amp * Math.sin(x * 0.075 + ph + off) + amp * 0.55 * Math.sin(x * 0.16 - ph * 1.35 + off) + rip]);
      }
      return out;
    };
    const toD = (pts: [number, number][]) => pts.map((p, k) => (k ? 'L' : 'M') + p[0].toFixed(2) + ' ' + p[1].toFixed(2)).join('');

    let raf = 0;
    let running = false;
    let last = performance.now();

    const frame = (now: number) => {
      if (!running) return;
      const dt = Math.min(50, now - last);
      last = now;
      const k = dt / 16.7;
      const mobile = window.innerWidth < 768;
      const ph = reduced ? 0 : now / 520;
      const pt = pointer.current;
      hover += (pt.target - hover) * Math.min(1, dt / 120);

      const prog = cl(scrollYProgress.get());
      const seg = 1 / n;
      const i = Math.min(n - 1, Math.floor(prog / seg));
      const lp = cl((prog - i * seg) / seg);
      const isLast = i === n - 1;
      if (i !== cur) {
        cur = i;
        els = grab(i);
        setActive(i);
      }

      // Liquid level: pours in, settles, drains away before the next project (the last one stays full).
      const pour = cl((lp - 0.03) / 0.5);
      const drain = isLast ? 0 : cl((lp - 0.86) / 0.14);
      const level = (easeInOut(pour) * 112 - 6) * (1 - easeInOut(drain));
      const turb = reduced ? 0 : (1 - cl((lp - 0.45) / 0.2)) * (level > 0 ? 1 : 0) + drain * 0.8;
      const amp = reduced ? 0 : 1.2 + turb * 3.3;
      const vis = level > -2 && level < 104;
      const pts = mobile ? 28 : 40;

      const front = surface(level, ph, amp, 0, pts);
      const fd = toD(front);
      const rev = revs.current[i];
      if (rev)
        rev.style.clipPath =
          level <= -5 ? 'inset(100% 0 0 0)' : level >= 106 ? 'none' : 'polygon(' + front.map((p) => p[0].toFixed(2) + '% ' + p[1].toFixed(2) + '%').join(',') + ',100% 110%,0% 110%)';
      back.current?.setAttribute('d', vis ? toD(surface(level + 2.4, ph * 0.82, amp * 0.9, 2.1, pts)) + 'L100 110L0 110Z' : '');
      band.current?.setAttribute('d', vis ? fd + `L100 ${(100 - level + 7).toFixed(2)}L0 ${(100 - level + 7).toFixed(2)}Z` : '');
      line.current?.setAttribute('d', vis ? fd : '');

      // The pour stream and its splash.
      const top = 100 - level;
      const streaming = !reduced && lp > 0.02 && lp < 0.55 && level < 100;
      const sw = streaming ? (1.6 + 1.2 * Math.sin(ph * 2.3)) * cl((lp - 0.02) / 0.04) * cl((0.55 - lp) / 0.06) : 0;
      const sx = 48 + 2 * Math.sin(ph * 0.7);
      stream.current?.setAttribute(
        'd',
        sw > 0
          ? `M${sx - sw / 2} -2C${sx - sw / 2 + 0.6} ${top * 0.4} ${sx - sw * 0.7} ${top * 0.8} ${sx - sw * 0.9} ${top + 0.5}L${sx + sw * 0.9} ${top + 0.5}C${sx + sw * 0.7} ${top * 0.8} ${sx + sw / 2 - 0.6} ${top * 0.4} ${sx + sw / 2} -2Z`
          : '',
      );
      if (streaming && Math.random() < dt / 30) {
        const d = drops[dropIdx++ % drops.length]!;
        Object.assign(d, { x: sx + (Math.random() - 0.5) * 3, y: top, vx: (Math.random() - 0.5) * 1.6, vy: -1.2 - Math.random() * 1.6, r: 0.4 + Math.random() * 0.7, l: 1 });
      }
      for (const d of drops) {
        if (d.l <= 0) {
          if (d.el.getAttribute('r') !== '0') d.el.setAttribute('r', '0');
          continue;
        }
        d.l -= 0.035 * k;
        d.x += d.vx * k;
        d.y += d.vy * k;
        d.vy += 0.18 * k;
        d.el.setAttribute('cx', d.x.toFixed(2));
        d.el.setAttribute('cy', d.y.toFixed(2));
        d.el.setAttribute('r', d.l > 0 ? String(d.r) : '0');
        d.el.setAttribute('opacity', Math.max(0, d.l).toFixed(2));
      }

      // Bubbles rising through the liquid.
      const showB = !reduced && level > 8;
      for (const b of bubbles) {
        if (!showB) {
          b.el.setAttribute('r', '0');
          continue;
        }
        b.o = (b.o + (0.0025 * b.s + turb * 0.004) * k) % 1;
        b.el.setAttribute('cx', (b.x + Math.sin(ph + b.x) * 0.8).toFixed(2));
        b.el.setAttribute('cy', (100 - b.o * Math.max(0, level - 4)).toFixed(2));
        b.el.setAttribute('r', String(b.r));
        b.el.setAttribute('stroke', `rgba(255,255,255,${(0.55 * (1 - b.o) * cl(turb + 0.25)).toFixed(2)})`);
      }

      // The screenshot comes into focus under the liquid.
      const reveal = cl(level / 100);
      const er = easeOut(reveal);
      const shot = shots.current[i];
      if (shot) {
        shot.style.transform = `scale(${(1.12 - 0.12 * er).toFixed(4)})`;
        const bl = reduced ? 0 : (1 - er) * (mobile ? 4 : 6);
        shot.style.filter = bl > 0.05 ? `blur(${bl.toFixed(2)}px) saturate(${(0.6 + 0.4 * reveal).toFixed(2)})` : 'none';
      }
      const tint = tints.current[i];
      if (tint) tint.style.opacity = (0.85 * (1 - easeOut(cl(level / 105)))).toFixed(2);
      if (sheen.current) sheen.current.style.left = (reduced ? 30 : -30 + ((ph * 9) % 160)).toFixed(1) + '%';

      // Text choreography.
      const txtIn = cl((lp - 0.18) / 0.42);
      const txtOut = isLast ? 0 : cl((lp - 0.84) / 0.12);
      const keep = 1 - txtOut;
      els.numRect?.setAttribute('y', (110 - 110 * reveal).toFixed(2));
      if (els.status) {
        const s = easeOut(cl(txtIn * 3));
        els.status.style.opacity = (s * keep).toFixed(3);
        els.status.style.transform = reduced ? '' : `translateY(${((1 - s) * 12 - txtOut * 20).toFixed(2)}px)`;
      }
      const nl = els.letters.length;
      const blurLetters = !reduced && !mobile;
      els.letters.forEach((e, j) => {
        const v = easeOut(cl(txtIn * 1.7 - (j / nl) * 0.9));
        e.style.opacity = (v * keep).toFixed(3);
        if (reduced) return;
        e.style.transform = `translateY(${((1 - v) * 0.5 - txtOut * 0.45).toFixed(3)}em) rotate(${((1 - v) * 8).toFixed(2)}deg)`;
        const b = (1 - v) * 8 + txtOut * 6;
        e.style.filter = blurLetters && b > 0.05 ? `blur(${b.toFixed(2)}px)` : 'none';
      });
      if (els.outcome) {
        const w = easeOut(cl((txtIn - 0.35) / 0.45));
        els.outcome.style.clipPath = `inset(0 ${(100 - w * 100).toFixed(2)}% -0.3em 0)`;
        els.outcome.style.opacity = String(keep);
      }
      els.fades.forEach((e, j) => {
        const c = easeOut(cl((txtIn - 0.5 - j * 0.1) / 0.3));
        e.style.opacity = (c * keep).toFixed(3);
        e.style.transform = reduced ? '' : `translateY(${((1 - c) * 10).toFixed(2)}px) scale(${(0.96 + 0.04 * c).toFixed(3)})`;
        e.style.pointerEvents = c * keep > 0.5 ? '' : 'none';
      });

      // Progress vials and bar.
      vials.current.forEach((v, j) => {
        if (v) v.style.transform = `scaleX(${j < i ? 1 : j === i ? reveal.toFixed(3) : 0})`;
      });
      if (bar.current) bar.current.style.transform = `scaleX(${prog.toFixed(4)})`;

      // Glass tilts toward a mouse (not on touch).
      const ti = pt.mouse && !mobile && !reduced ? hover : 0;
      if (tiltBox.current) tiltBox.current.style.transform = `rotateY(${((pt.x - 0.5) * ti * 8).toFixed(2)}deg) rotateX(${((0.5 - pt.y) * ti * 6).toFixed(2)}deg)`;

      raf = requestAnimationFrame(frame);
    };

    // Only animate while the section is near the screen.
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting && !running) {
          running = true;
          last = performance.now();
          raf = requestAnimationFrame(frame);
        } else if (!e?.isIntersecting && running) {
          running = false;
          cancelAnimationFrame(raf);
        }
      },
      { rootMargin: '200px 0px' },
    );
    io.observe(root);

    return () => {
      io.disconnect();
      running = false;
      cancelAnimationFrame(raf);
      bubbles.forEach((b) => b.el.remove());
      drops.forEach((d) => d.el.remove());
    };
  }, [n, reduced, scrollYProgress]);

  const onPointer = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    const p = pointer.current;
    p.x = cl((e.clientX - r.left) / r.width);
    p.y = cl((e.clientY - r.top) / r.height);
    p.target = 1;
    p.mouse = e.pointerType === 'mouse';
  };
  const onLeave = () => {
    pointer.current.target = 0;
  };

  const p = projects[active]!;
  const href = p.liveUrl || p.previewUrl;

  return (
    <div ref={track} className="relative mx-auto max-w-7xl" style={{ height: `${n * 115 + 25}svh` }}>
      {/* Jump targets for the hero pills and the gallery */}
      {projects.map((x, i) => (
        <span
          key={x.id}
          id={`case-${x.id}`}
          aria-hidden
          className="pointer-events-none absolute left-0 h-px w-px"
          style={{ top: `calc((100% - 100svh) * ${Math.min(0.999, (i + ANCHOR_AT) / n)})` }}
        />
      ))}

      <div className="sticky top-0 flex h-[100svh] flex-col justify-center pb-3 pt-[68px] md:pb-6 md:pt-20">
        <article className="relative mx-auto flex max-h-full w-full flex-col md:h-full md:max-h-[760px] overflow-hidden rounded-[24px] border border-line bg-surface shadow-[0_50px_100px_-50px_rgb(0_0_0/0.55)] md:grid md:max-h-[min(82svh,740px)] md:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] md:rounded-[30px]">
          <div aria-hidden className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-accent/15 blur-3xl" />

          {/* The glass */}
          <div className="relative shrink-0 p-2 [perspective:1200px] md:order-last md:p-3 md:pl-0">
            <div ref={tiltBox} className="relative aspect-[4/3] max-h-[40svh] w-full transition-transform duration-300 ease-out [transform-style:preserve-3d] md:aspect-auto md:h-full md:max-h-none">
              <a
                ref={glass}
                href={href || undefined}
                target={href ? '_blank' : undefined}
                rel="noreferrer"
                tabIndex={-1}
                aria-hidden
                data-cursor={href ? t.work.visitCursor : undefined}
                onPointerMove={onPointer}
                onPointerDown={onPointer}
                onPointerLeave={onLeave}
                onPointerUp={(e) => e.pointerType !== 'mouse' && onLeave()}
                onPointerCancel={onLeave}
                className="absolute inset-0 block touch-pan-y overflow-hidden rounded-[18px] bg-surface-2 shadow-[inset_0_0_0_1px_rgb(var(--accent)/0.22),0_40px_80px_-40px_rgb(var(--accent)/0.55)] [transform:translateZ(0)] md:rounded-[24px]"
              >
                {projects.map((x, i) => (
                  <div
                    key={x.id}
                    ref={(el) => {
                      revs.current[i] = el;
                    }}
                    className={cn('absolute inset-0 [will-change:clip-path]', i === active ? 'visible' : 'invisible')}
                    style={{ clipPath: 'inset(100% 0 0 0)' }}
                  >
                    <div
                      ref={(el) => {
                        shots.current[i] = el;
                      }}
                      className="absolute inset-0 [will-change:transform,filter]"
                    >
                      <Shot project={x} />
                      <div
                        ref={(el) => {
                          tints.current[i] = el;
                        }}
                        className="absolute inset-0 bg-accent mix-blend-color"
                      />
                    </div>
                  </div>
                ))}

                <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
                  <defs>
                    <linearGradient id={`${uid}-men`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" style={{ stopColor: 'rgb(255 255 255)', stopOpacity: 0.85 }} />
                      <stop offset="0.35" style={{ stopColor: 'rgb(var(--accent))', stopOpacity: 0.8 }} />
                      <stop offset="1" style={{ stopColor: 'rgb(var(--accent))', stopOpacity: 0 }} />
                    </linearGradient>
                    <linearGradient id={`${uid}-strm`} x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0" style={{ stopColor: 'rgb(var(--accent))' }} />
                      <stop offset="0.45" style={{ stopColor: 'rgb(255 255 255)', stopOpacity: 0.9 }} />
                      <stop offset="1" style={{ stopColor: 'rgb(var(--accent))' }} />
                    </linearGradient>
                  </defs>
                  <path ref={back} style={{ fill: 'rgb(var(--accent))', opacity: 0.28 }} />
                  <path ref={band} fill={`url(#${uid}-men)`} />
                  <path ref={line} fill="none" stroke="rgb(255 255 255)" strokeOpacity={0.9} strokeWidth={1} vectorEffect="non-scaling-stroke" />
                  <path ref={stream} fill={`url(#${uid}-strm)`} />
                  <g ref={dropsG} fill="rgb(255 255 255)" opacity={0.9} />
                  <g ref={bubG} />
                </svg>

                <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(115deg,rgb(255_255_255/0.10)_0%,transparent_28%,transparent_70%,rgb(255_255_255/0.05)_100%)]" />
                <div ref={sheen} aria-hidden className="pointer-events-none absolute -bottom-[20%] -top-[20%] w-[18%] skew-x-[-14deg] bg-[linear-gradient(90deg,transparent,rgb(255_255_255/0.08),transparent)]" />
              </a>
            </div>
          </div>

          {/* The story */}
          <div className="relative flex min-h-0 flex-col gap-3 overflow-hidden px-4 pb-5 pt-2 md:flex-1 sm:px-6 md:gap-6 md:p-10">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-1.5" aria-hidden>
                {projects.map((x, i) => (
                  <span key={x.id} className={cn('relative h-1.5 w-7 overflow-hidden rounded-full md:h-2 md:w-9', i === active ? 'ring-1 ring-accent/70' : 'ring-1 ring-line')}>
                    <span
                      ref={(el) => {
                        vials.current[i] = el;
                      }}
                      className="absolute inset-0 origin-left scale-x-0 bg-accent"
                    />
                  </span>
                ))}
              </div>
              <span className="text-xs font-semibold tabular-nums text-subtle sm:text-sm" aria-live="polite">
                {String(active + 1).padStart(2, '0')} / {String(n).padStart(2, '0')}
              </span>
            </div>

            <div className="grid min-h-0 md:flex-1 md:items-center">
              {projects.map((x, i) => (
                <StoryPanel
                  key={x.id}
                  project={x}
                  index={i}
                  uid={uid}
                  current={i === active}
                  setRef={(el) => {
                    panels.current[i] = el;
                  }}
                />
              ))}
            </div>
          </div>

          {/* Overall progress */}
          <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-line/60">
            <span ref={bar} className="absolute inset-0 origin-left scale-x-0 bg-accent" />
          </span>
        </article>
      </div>
    </div>
  );
}

function StoryPanel({
  project: p,
  index,
  uid,
  current,
  setRef,
}: {
  project: PublicProject;
  index: number;
  uid: string;
  current: boolean;
  setRef: (el: HTMLDivElement | null) => void;
}) {
  const { t, fmt } = useI18n();
  const num = String(index + 1).padStart(2, '0');
  const words = p.name.split(/\s+/).filter(Boolean);
  const clip = `${uid}-num-${index}`;

  return (
    <div
      ref={setRef}
      aria-hidden={!current}
      // React 18 only sets `inert` from a string; it keeps hidden panels' links out of the tab order
      inert={!current ? ('' as unknown as boolean) : undefined}
      className={cn('col-start-1 row-start-1 min-w-0', !current && 'invisible')}
    >
      {/* Big number that fills with the glass */}
      <svg viewBox="0 0 200 110" className="-ml-1 mb-1 block h-[clamp(40px,7svh,56px)] w-auto overflow-visible md:mb-3 md:h-[clamp(56px,10svh,92px)]" aria-hidden>
        <defs>
          <clipPath id={clip}>
            <rect data-num x="0" y="110" width="200" height="120" />
          </clipPath>
        </defs>
        <text x="0" y="96" fontSize="118" fontWeight="800" letterSpacing="-6" fill="none" strokeWidth="1.6" style={{ stroke: 'rgb(var(--accent) / 0.45)' }}>
          {num}
        </text>
        <text x="0" y="96" fontSize="118" fontWeight="800" letterSpacing="-6" clipPath={`url(#${clip})`} style={{ fill: 'rgb(var(--accent))' }}>
          {num}
        </text>
      </svg>

      <p data-status className="text-xs font-semibold tracking-[0.02em] text-muted sm:text-sm">
        {t.status[p.status]}, {new Date(p.startDate).getUTCFullYear()}
      </p>

      <h3 aria-label={p.name} className="mt-1.5 line-clamp-2 text-[clamp(1.5rem,7vw,2rem)] font-extrabold leading-[1.02] tracking-[-0.045em] md:mt-2 md:line-clamp-none md:text-[clamp(2.1rem,4.2vw,3.8rem)]">
        {words.map((w, wi) => (
          <span key={wi} aria-hidden>
            <span className="inline-block whitespace-nowrap">
              {[...w].map((c, ci) => (
                <span key={ci} data-l className="inline-block will-change-transform">
                  {c}
                </span>
              ))}
            </span>
            {wi < words.length - 1 && ' '}
          </span>
        ))}
      </h3>

      {p.outcome && (
        <p data-outcome className="mt-2 line-clamp-2 pb-[0.1em] text-[15px] font-bold leading-snug tracking-[-0.01em] text-accent-fg md:mt-4 md:line-clamp-3 md:text-[clamp(1.1rem,1.7vw,1.45rem)]">
          {p.outcome}
        </p>
      )}

      {p.summary && (
        <p data-fade className="mt-3 hidden max-w-[52ch] leading-relaxed text-muted md:line-clamp-2 [@media(min-height:820px)]:md:line-clamp-3">
          {p.summary}
        </p>
      )}

      {p.stack.length > 0 && (
        <ul data-fade className="mt-3 flex max-h-[1.75rem] flex-wrap gap-1.5 overflow-hidden md:mt-5 md:max-h-[3.9rem] md:gap-2">
          {p.stack.map((s) => (
            <li key={s} className="rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-semibold text-heading sm:px-3 sm:text-xs">
              {s}
            </li>
          ))}
        </ul>
      )}

      {p.testimonial.quote && (
        <figure data-fade className="mt-5 hidden rounded-2xl border border-line bg-bg/40 p-4 [@media(min-height:900px)]:md:block">
          <Quote className="h-4 w-4 text-accent-fg" aria-hidden />
          <blockquote className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-ink">{p.testimonial.quote}</blockquote>
          {p.testimonial.author && (
            <figcaption className="mt-2 text-xs text-muted">
              <span className="font-bold text-heading">{p.testimonial.author}</span>
              {p.testimonial.role && `, ${p.testimonial.role}`}
            </figcaption>
          )}
        </figure>
      )}

      {(p.liveUrl || p.previewUrl || p.repoUrl) && (
        <div data-fade className="mt-4 flex gap-2 md:mt-6 md:flex-wrap">
          <CaseLink href={p.liveUrl || p.previewUrl} label={p.liveUrl ? t.work.visit : t.work.preview} primary liquid className="min-w-0 flex-1 justify-center md:flex-none" />
          {p.liveUrl && p.previewUrl && <CaseLink href={p.previewUrl} label={t.work.preview} icon={<Eye className="h-4 w-4 md:hidden" />} className="max-md:w-11 max-md:px-0 max-md:justify-center" hideLabelOnPhone />}
          {p.repoUrl && (
            <a
              href={p.repoUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={fmt(t.work.source, { name: p.name })}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line text-heading transition-colors hover:border-heading"
            >
              <Github className="h-4 w-4" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}

/** The project's screenshot, or a tidy mock browser when it has none. */
function Shot({ project: p }: { project: PublicProject }) {
  const [failed, setFailed] = useState(false);
  const src = failed ? '' : p.coverImage || p.gallery[0] || '';
  if (!src) return <MockFrame project={p} />;
  return src.startsWith('https://') ? (
    <Image src={src} alt="" fill sizes="(min-width: 768px) 55vw, 100vw" className="object-cover" onError={() => setFailed(true)} />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="absolute inset-0 h-full w-full object-cover" onError={() => setFailed(true)} />
  );
}

/** Shown when a project has no images yet, so every glass still looks finished. */
function MockFrame({ project: p }: { project: PublicProject }) {
  let host = '';
  try {
    host = p.liveUrl ? new URL(p.liveUrl).host : '';
  } catch {}
  return (
    <div className="absolute inset-0 flex flex-col bg-surface p-4 sm:p-8">
      <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-line bg-bg shadow-2xl">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <span className="h-2.5 w-2.5 rounded-full bg-subtle/50" />
          <span className="h-2.5 w-2.5 rounded-full bg-subtle/50" />
          <span className="h-2.5 w-2.5 rounded-full bg-subtle/50" />
          <span className="ml-3 truncate rounded-full bg-surface-2 px-3 py-1 text-xs text-muted">{host || p.name.toLowerCase().replace(/\s+/g, '') + '.app'}</span>
        </div>
        <div className="relative flex-1 overflow-hidden">
          <div className="bg-dots absolute inset-0 opacity-70" />
          <div className="absolute -right-10 -top-10 h-64 w-64 rounded-full bg-accent/30 blur-3xl" />
          <div className="absolute bottom-6 left-6 right-6 grid gap-3">
            <div className="h-3 w-2/3 rounded-full bg-heading/15" />
            <div className="h-3 w-1/2 rounded-full bg-heading/10" />
            <div className="mt-2 grid grid-cols-3 gap-3">
              <div className="h-12 rounded-xl bg-accent/20 sm:h-16" />
              <div className="h-12 rounded-xl bg-heading/10 sm:h-16" />
              <div className="h-12 rounded-xl bg-heading/10 sm:h-16" />
            </div>
          </div>
          <span className="absolute left-6 top-5 text-[clamp(3rem,7vw,6rem)] font-extrabold tracking-[-0.06em] text-heading/[0.08]">{initials(p.name)}</span>
        </div>
      </div>
    </div>
  );
}

function CaseLink({
  href,
  label,
  primary,
  liquid,
  icon,
  hideLabelOnPhone,
  className,
}: {
  href: string;
  label: string;
  primary?: boolean;
  liquid?: boolean;
  icon?: React.ReactNode;
  hideLabelOnPhone?: boolean;
  className?: string;
}) {
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label={hideLabelOnPhone ? label : undefined}
      className={cn(
        'group/link relative inline-flex h-11 shrink-0 items-center gap-2 overflow-hidden whitespace-nowrap rounded-full px-5 text-sm font-bold transition-colors',
        primary ? 'bg-heading text-bg' : 'border border-line text-heading hover:border-heading',
        primary && !liquid && 'hover:bg-accent hover:text-accent-ink',
        className,
      )}
    >
      {/* Liquid fill on hover */}
      {liquid && <span aria-hidden className="absolute inset-x-0 bottom-0 h-0 bg-accent transition-[height] duration-500 ease-[cubic-bezier(.2,.8,.2,1)] group-hover/link:h-full" />}
      {icon}
      <span className={cn('relative min-w-0 truncate transition-colors duration-300', liquid && 'group-hover/link:text-accent-ink', hideLabelOnPhone && 'max-md:hidden')}>{label}</span>
      <ArrowUpRight
        className={cn(
          'relative h-4 w-4 shrink-0 transition-transform duration-300 group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5',
          liquid && 'group-hover/link:text-accent-ink',
          hideLabelOnPhone && 'max-md:hidden',
        )}
      />
    </a>
  );
}
