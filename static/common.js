"use strict";
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const signed = n => (n > 0 ? "+" : n < 0 ? "\u2212" : "") + Math.abs(n);
const num = n => String(n).replace("-", "\u2212");
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return this[k] || null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { this[k] = v; } }
};
const initials = n => { const w = n.trim().split(/\s+/); return (w.length > 1 ? [...w[0]][0] + [...w[1]][0] : [...n.trim()].slice(0, 2).join("")).toUpperCase(); };

/* A team's blob: an organic shape grown from its id, so it looks the same on every screen and after a reload. */
function blobPath(seed, r) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const rand = () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
  const n = 6 + Math.floor(rand() * 3), spin = rand();
  const pts = Array.from({ length: n }, (_, i) => {
    const a = (i + spin + (rand() - .5) * .35) / n * 2 * Math.PI, k = r * (.86 + rand() * .3);
    return [k * Math.cos(a), k * Math.sin(a)];
  });
  const at = i => pts[(i + n) % n], f = v => v.toFixed(2);
  // A Catmull-Rom curve through the points, written as Beziers, keeps the outline smooth.
  return "M" + pts[0].map(f) + pts.map((p, i) => {
    const a = at(i - 1), b = at(i + 1), c = at(i + 2);
    return "C" + [p[0] + (b[0] - a[0]) / 6, p[1] + (b[1] - a[1]) / 6, b[0] - (c[0] - p[0]) / 6, b[1] - (c[1] - p[1]) / 6, b[0], b[1]].map(f);
  }).join("") + "Z";
}
/* The blob with the team's initials, as SVG shapes centred on 0,0. "ring" adds a white line for dark backgrounds. */
function avatar(t, r, ring) {
  const d = blobPath(t.id || t.name, r), ini = initials(t.name), size = r * (ring ? 1.04 : 1.2);
  const wide = [...ini].reduce((w, c) => w + ("MW".includes(c) ? .95 : c === "I" ? .35 : .68), 0) * size > r * 1.8;
  return `<path d="${d}" fill="${t.color}" stroke="#000" stroke-width="${r * (ring ? .36 : .16)}" stroke-linejoin="round"/>${ring ? `<path d="${d}" fill="none" stroke="#fff" stroke-width="${r * .15}"/>` : ""}<text y="${size * .36}" text-anchor="middle" font-size="${size}"${wide ? ` textLength="${r * 1.8}" lengthAdjust="spacingAndGlyphs"` : ""} font-weight="800" fill="#000">${esc(ini)}</text>`;
}
const pip = t => `<svg class="pip" viewBox="-14.5 -14.5 29 29" aria-hidden="true">${avatar(t, 12)}</svg>`;

/* Confetti on its own canvas. "rain" falls for about six seconds and settles along the bottom; "burst" is a
   short pop that clears itself. With reduced motion it's a still scatter. Returns a function that removes it. */
function confetti(colors, kind) {
  const cv = document.createElement("canvas"), x = cv.getContext("2d"), rain = kind === "rain";
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches, END = rain ? 6.2 : 2.4;
  cv.className = "confetti"; cv.setAttribute("aria-hidden", "true"); document.body.append(cv);
  const bits = Array.from({ length: rain ? 320 : 120 }, (_, i) => ({ c: colors[i % colors.length], a: Math.random(), b: Math.random(), d: Math.random(), e: Math.random() }));
  let t = 0, t0, raf;
  function paint() {
    const W = innerWidth, H = innerHeight, s = Math.max(9, Math.min(W, H) / 60);
    x.clearRect(0, 0, W, H);
    for (const p of bits) {
      let px, py, turn = p.e * 6, flip = 1;
      const floor = H - s / 2 - p.e * p.e * H * .05;
      if (still) { px = p.a * W; py = floor; }
      else if (rain) {
        const age = t - p.b * 2.6, fall = 2.2 + p.d * 1.2;
        if (age <= 0) continue;
        const k = Math.min(1, age / fall), moved = Math.min(age, fall);
        px = p.a * W + Math.sin(moved * 3 + p.e * 6) * s * 1.6; py = -s + (floor + s) * k;
        turn += moved * (p.d - .5) * 9; if (k < 1) flip = Math.cos(age * 7 + p.a * 6);
      } else {
        const way = p.a * 2 * Math.PI, far = (.3 + p.b * .7) * W * .42 * (1 - Math.exp(-4 * t));
        px = W / 2 + Math.cos(way) * far; py = H * .4 + Math.sin(way) * far + H * .16 * t * t * (.6 + p.e * .8);
        turn += t * (p.d - .5) * 14; flip = Math.cos(t * 9 + p.a * 6);
        x.globalAlpha = Math.max(0, Math.min(1, (END - t) / .7));
      }
      x.save(); x.translate(px, py); x.rotate(turn); x.scale(1, Math.abs(flip) < .15 ? .15 : flip);
      x.fillStyle = p.c; x.strokeStyle = "rgba(0,0,0,.6)"; x.fillRect(-s / 2, -s * .3, s, s * .6); x.strokeRect(-s / 2, -s * .3, s, s * .6);
      x.restore();
    }
  }
  const size = () => { const d = devicePixelRatio || 1; cv.width = innerWidth * d; cv.height = innerHeight * d; x.setTransform(d, 0, 0, d, 0, 0); paint(); };
  const step = now => { t0 ??= now; t = Math.min(END, (now - t0) / 1000); paint(); if (t < END) raf = requestAnimationFrame(step); };
  addEventListener("resize", size); size();
  if (!still) raf = requestAnimationFrame(step);
  return () => { cancelAnimationFrame(raf); removeEventListener("resize", size); cv.remove(); };
}

async function post(path, body, key) {
  let r;
  try { r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "X-Key": key || "" }, body: JSON.stringify(body) }); }
  catch { throw new Error("No connection. Try again"); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "That didn't go through. Try again");
  return d;
}

/* Long polling: one request waits until something changes. Survives proxies, sleeping phones and restarts. */
function connect({ role, key, onState, onDenied, onLink }) {
  let v = 0, stop = false, ctl, woke = 0;
  (async function loop() {
    while (!stop) {
      ctl = new AbortController();
      const kill = setTimeout(() => ctl.abort(), 28000);
      try {
        const r = await fetch(`/api/poll?role=${role}&v=${v}`, { headers: { "X-Key": key }, signal: ctl.signal, cache: "no-store" });
        if (r.status === 401) { stop = true; onDenied(); break; }
        if (!r.ok) throw 0;
        const s = await r.json();
        v = s.v; s.at = performance.now(); onLink && onLink(true); onState(s);
      } catch (e) {
        if (stop) break;
        if (Date.now() - woke > 500) onLink && onLink(false);
        await new Promise(r => setTimeout(r, 700));
      } finally { clearTimeout(kill); }
    }
  })();
  const wake = () => { if (!document.hidden) { woke = Date.now(); v = 0; ctl && ctl.abort(); } };
  document.addEventListener("visibilitychange", wake);
  addEventListener("online", wake);
}
const left = s => s && s.timer ? Math.max(0, s.timer.left - (performance.now() - s.at) / 1000) : null;

async function keepAwake() {
  try { if ("wakeLock" in navigator && !document.hidden) await navigator.wakeLock.request("screen"); } catch {}
}
document.addEventListener("visibilitychange", keepAwake);

/* A quiz file picks its theme and may recolour it. */
let theme = null, themeSig = "";
function useTheme(t) {
  const sig = JSON.stringify(t); if (sig === themeSig) return false; themeSig = sig;
  const el = document.documentElement; el.dataset.theme = t.name; el.removeAttribute("style");
  for (const [k, v] of Object.entries(t.colors || {})) if (/^#[0-9a-f]{6}$/i.test(v)) el.style.setProperty("--" + k.replace(/[^a-z-]/g, ""), v);
  theme = THEMES[t.name] || THEMES.classic; return true;
}
