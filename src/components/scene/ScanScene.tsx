import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

interface ScanSceneProps {
  /** where the horizon crosses at the centre, in % from the top (a [--horizon:..] class on the section also works, per breakpoint) */
  horizon?: string;
  /** the same seed draws the same ground: pass the token address so every token has its own place */
  seed?: string;
  /** the verdict behind the light; the scene repaints when it changes (a fresh scan, a scan that just succeeded) */
  tone?: string;
  /** the scene is a card or fills the screen, so there is no page under it to melt into (light theme) */
  boxed?: boolean;
  children?: ReactNode;
}

// small seeded generator: the scene of a token never changes between visits
function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

// The ground is real: NASA's Black Marble 2016 map of Earth's lights at night (NASA Earth Observatory, Suomi NPP VIIRS;
// public domain), Europe, the Mediterranean and the Nile with north up and west on the left, as on any map: never flip it, a
// flipped map is a mirror image of the Earth and people notice (Gabriel, 2026-12-28). One file, loaded once after
// the first paint; until then (and if it fails) the scene shows the drawn sky, atmosphere and signals only.
let groundImage: HTMLImageElement | null = null;
let groundLoading: Promise<void> | null = null;
function loadGround(): Promise<void> {
  if (!groundLoading) {
    groundLoading = new Promise((resolve) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => { groundImage = img; resolve(); };
      img.onerror = () => resolve();
      img.src = "/scene/ground-europe-night.jpg";
    });
  }
  return groundLoading;
}

function draw(canvas: HTMLCanvasElement, seed: string) {
  const host = canvas.parentElement; if (!host) return;
  const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d"); if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cs = getComputedStyle(host);
  const tone = cs.getPropertyValue("--tone").trim() || "227 100% 62%";
  const warm = "34 100% 72%";
  const hv = cs.getPropertyValue("--horizon").trim();
  const horizonY = hv.endsWith("px") ? parseFloat(hv) : h * ((parseFloat(hv) || 60) / 100);
  const rand = rng(seed);
  const R = Math.max(w * 1.25, 1100);            // the ground is one very large sphere, the camera is low above it
  const cx = w / 2, hy = horizonY, cy = hy + R;
  const limbY = (x: number) => cy - Math.sqrt(Math.max(0, R * R - (x - cx) * (x - cx)));

  // sky
  const sky = ctx.createLinearGradient(0, 0, 0, hy);
  sky.addColorStop(0, "hsl(226 45% 4%)"); sky.addColorStop(1, "hsl(228 58% 11%)");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
  // stars, fewer and fainter toward the horizon
  const stars = Math.min(260, Math.round((w * hy) / 5200));
  for (let i = 0; i < stars; i++) {
    const x = rand() * w, y = rand() * rand() * hy * 0.95;
    // text sits on the left of every hero: stars there stay faint and small, so one never reads as a dot on a letter
    const overText = x < w * 0.62;
    const r = overText ? 0.3 + rand() * 0.25 : 0.3 + rand() * rand() * 1.1;
    ctx.fillStyle = `hsl(220 60% 92% / ${overText ? 0.12 + rand() * 0.2 : 0.25 + rand() * 0.65})`;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
  }
  // atmosphere: the light follows the curve of the ground and takes the colour of the verdict
  const atm = ctx.createRadialGradient(cx, cy, R - 2, cx, cy, R + Math.max(180, h * 0.42));
  atm.addColorStop(0, `hsl(${tone} / 0.95)`); atm.addColorStop(0.03, `hsl(${tone} / 0.5)`);
  atm.addColorStop(0.22, `hsl(${tone} / 0.16)`); atm.addColorStop(0.55, "hsl(226 85% 58% / 0.07)"); atm.addColorStop(1, "hsl(226 85% 58% / 0)");
  ctx.fillStyle = atm; ctx.fillRect(0, 0, w, h);
  // the ground
  const ground = ctx.createRadialGradient(cx, cy, Math.max(0, R - Math.max(260, h * 0.6)), cx, cy, R);
  ground.addColorStop(0, "hsl(222 40% 3%)"); ground.addColorStop(0.75, "hsl(224 46% 7%)"); ground.addColorStop(1, "hsl(226 52% 13%)");
  ctx.fillStyle = ground; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.2832); ctx.fill();
  // the real lights, laid on the ground in perspective: far rows squeezed toward the horizon, near rows wide
  const depthPx = Math.max(h - hy, 80);
  if (groundImage) {
    const tw = groundImage.naturalWidth, th = groundImage.naturalHeight;
    const span = 0.86, shift = rand() * (1 - span);   // each token looks down on a slightly different stretch
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R - 1, 0, 6.2832); ctx.clip();
    ctx.globalCompositeOperation = "lighter";
    const top = Math.max(0, Math.floor(hy)), rows = Math.ceil(h - top);
    const DEPTH = 1.55;                                // lower = less squeeze at the horizon, so cities stay points
    for (let i = 0; i < rows; i++) {
      const t = Math.pow(Math.min(1, (i + 0.5) / (depthPx * 1.05)), 1 / DEPTH);
      const t2 = Math.pow(Math.min(1, (i + 1.5) / (depthPx * 1.05)), 1 / DEPTH);
      const sy = t * th * 0.92, sh = Math.max(1, (t2 - t) * th * 0.92);
      const dw = Math.max(w * 1.1, tw * span * 0.62) * (0.8 + 0.35 * t);
      for (const a of [Math.min(1, 0.35 + 1.1 * t), 0.55 * t]) {   // second pass lifts the near ground
        ctx.globalAlpha = a;
        ctx.drawImage(groundImage, tw * shift, sy, tw * span, sh, cx - dw / 2, top + i, dw, 1);
      }
    }
    ctx.restore();
  }
  // the lit rim
  ctx.strokeStyle = "hsl(0 0% 100% / 0.85)"; ctx.lineWidth = 1.25; ctx.shadowColor = `hsl(${tone})`; ctx.shadowBlur = 18;
  ctx.beginPath(); ctx.arc(cx, cy, R, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke(); ctx.shadowBlur = 0;

  // signals of the scan on the ground, in the verdict colour, compressed toward the horizon the way the surface is
  const place = (u: number, t: number) => {            // u: -1..1 across, t: 0 at the horizon .. 1 at the bottom edge
    const x = cx + u * (w * 0.62) * (0.7 + 0.5 * t);
    return { x, y: limbY(Math.min(Math.max(x, cx - R + 1), cx + R - 1)) + Math.pow(t, 1.9) * depthPx * 1.05 + 2 };
  };
  const clusters: { u: number; t: number; n: number }[] = [];
  const nClusters = Math.round(Math.min(46, Math.max(14, w / 30)) * (groundImage ? 0.4 : 1));
  for (let i = 0; i < nClusters; i++) clusters.push({ u: rand() * 2.2 - 1.1, t: 0.03 + Math.pow(rand(), 1.4) * 0.97, n: 10 + Math.round(rand() * rand() * 90) });
  // flows between neighbouring clusters
  ctx.lineWidth = 0.75;
  for (let i = 0; i < clusters.length - 1; i += 2) {
    const a = place(clusters[i].u, clusters[i].t), b = place(clusters[i + 1].u, clusters[i + 1].t);
    const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    g.addColorStop(0, `hsl(${tone} / 0)`); g.addColorStop(0.5, `hsl(${tone} / 0.28)`); g.addColorStop(1, `hsl(${tone} / 0)`);
    ctx.strokeStyle = g; ctx.beginPath(); ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo((a.x + b.x) / 2, Math.min(a.y, b.y) - Math.abs(a.x - b.x) * 0.12, b.x, b.y); ctx.stroke();
  }
  for (const c of clusters) {
    const centre = place(c.u, c.t);
    const glow = ctx.createRadialGradient(centre.x, centre.y, 0, centre.x, centre.y, 26 + 60 * c.t);
    const gc = groundImage ? tone : warm;
    glow.addColorStop(0, `hsl(${gc} / ${0.05 + 0.08 * c.t})`); glow.addColorStop(1, `hsl(${gc} / 0)`);
    ctx.fillStyle = glow; ctx.fillRect(centre.x - 90, centre.y - 90, 180, 180);
    for (let k = 0; k < c.n; k++) {
      // gaussian-ish scatter, wide across and thin in depth
      const du = (rand() + rand() + rand() - 1.5) * 0.11, dt = (rand() + rand() + rand() - 1.5) * 0.07 * (0.3 + c.t);
      const t = Math.min(1, Math.max(0.012, c.t + dt)), p = place(c.u + du, t);
      if (p.y > h + 2 || p.x < -4 || p.x > w + 4) continue;
      const pick = rand(), col = groundImage ? tone : pick < 0.62 ? warm : pick < 0.86 ? tone : "210 40% 96%";
      ctx.fillStyle = `hsl(${col} / ${0.35 + rand() * 0.6})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, 0.35 + t * 1.15 * (0.6 + rand() * 0.8), 0, 6.2832); ctx.fill();
    }
  }
}

/**
 * The full-bleed scene behind a hero: Earth at night seen from low orbit (real lights, NASA Black Marble), the atmosphere lit
 * in the colour of the verdict (a tone-* class on an ancestor), the scan's signals on the ground in that colour. Painted once
 * on a canvas, no animation; it is a night scene in both themes, so text on it is always light.
 */
export default function ScanScene({ horizon, seed = "token-health-scan", tone, boxed = false, children }: ScanSceneProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current; if (!canvas?.parentElement) return;
    let frame = 0;
    const paint = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => draw(canvas, seed)); };
    paint();
    loadGround().then(paint);
    const ro = new ResizeObserver(paint); ro.observe(canvas.parentElement);
    return () => { ro.disconnect(); cancelAnimationFrame(frame); };
  }, [seed, horizon, tone]);
  const style = (horizon ? { "--horizon": horizon } : {}) as CSSProperties;
  return (
    <div className="scene" style={style} aria-hidden="true">
      <canvas ref={ref} className="absolute inset-0 h-full w-full" />
      {children}
      <div className={boxed ? "scene-fade scene-fade-boxed" : "scene-fade"} />
    </div>
  );
}
