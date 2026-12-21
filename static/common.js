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
const pip = t => `<span class="pip" style="--c:${t.color}">${esc(initials(t.name))}</span>`;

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
