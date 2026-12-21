"use strict";
/* A theme owns one picture: the card on the projector, plus the buzzer on phones.
   mount(card)            draw it once
   place(items)           items are {key, t: team, v: 0..1 where 1 is best, a: angle}
   clock(fraction, label) null, null means no clock running
   buzzer(hit)            the buzzer's picture
   words                  short phrases that change with the look */
/* The paper target. ring 1 is the outside edge, ring 10 the bull. Drawn in a -110..110 box. */
function targetSVG() {
  let s = "";
  for (let i = 1; i <= 10; i++) {
    const r = (11 - i) * 10, dark = i >= 4;
    s += `<g class="ring" data-i="${i}"><circle r="${r}" fill="${dark ? "#000" : "#fff"}" stroke="${dark ? "#fff" : "#000"}" stroke-width=".7"/>`;
    if (i < 9) for (const [x, y] of [[0, -1], [0, 1], [-1, 0], [1, 0]])
      s += `<text x="${x * (r - 5)}" y="${y * (r - 5)}" dy="2" font-size="5.6" font-weight="600" text-anchor="middle" fill="${dark ? "#fff" : "#000"}">${i}</text>`;
    s += "</g>";
  }
  return `<svg class="target" viewBox="-110 -110 220 220" aria-hidden="true">${s}<circle class="bull" r="5" fill="#fff"/><g class="marks"></g><g class="mid" hidden><circle r="24" fill="#000"/><text class="midnum" dy="10" text-anchor="middle" font-size="29" font-weight="800" fill="#fff"></text></g></svg>`;
}
const polar = (r, deg) => [r * 100 * Math.cos(deg * Math.PI / 180), r * 100 * Math.sin(deg * Math.PI / 180)];

const marker = t => `<g class="mark new">${avatar(t, 8.2, true)}</g>`;

/* Score markers on the target, as x,y in the same units as polar(). Ring n spans radius (10-n)*10 to (11-n)*10.
   The lowest score sits on ring 2, the highest on ring 10, the rest in proportion; all equal means all on ring 2.
   Below zero goes outside ring 1. Teams on one ring share it evenly, starting from the first one's own angle, and
   any two markers that still touch are nudged apart, sideways along the ring first. Items arrive in join order. */
const RING2 = 85, RING10 = 5, OUTSIDE = 105, EDGE = 90, APART = 22, STAY = .35;
function spreadMarks(items) {
  const scores = items.filter(m => m.score >= 0).map(m => m.score), lo = Math.min(...scores), hi = Math.max(...scores);
  const dots = items.map(m => {
    const r = m.score < 0 ? OUTSIDE : hi > lo ? RING2 - (RING2 - RING10) * (m.score - lo) / (hi - lo) : RING2;
    return { r, ring: Math.min(10, 11 - Math.ceil(r / 10)), out: m.score < 0 };
  });
  dots.forEach((d, i) => {
    const mates = dots.filter(e => e.ring === d.ring), rad = (items[dots.indexOf(mates[0])].a + 360 * mates.indexOf(d) / mates.length) * Math.PI / 180;
    d.home = rad; d.x = d.r * Math.cos(rad); d.y = d.r * Math.sin(rad);
  });
  const shift = (p, dx, dy) => {           // sideways in full, along the radius only a little, so it stays on its ring
    const r = Math.hypot(p.x, p.y), ux = r > 1e-6 ? p.x / r : Math.cos(p.home), uy = r > 1e-6 ? p.y / r : Math.sin(p.home);
    const out = dx * ux + dy * uy, keep = p.out ? 0 : STAY;
    p.x += dx - out * (1 - keep) * ux; p.y += dy - out * (1 - keep) * uy;
    const now = Math.hypot(p.x, p.y), to = p.out ? OUTSIDE : Math.min(now, EDGE);
    if (now > 1e-6 && to !== now) { p.x *= to / now; p.y *= to / now; }
  };
  for (let round = 0; round < 500; round++) {
    let touching = false;
    for (let i = 0; i < dots.length; i++) for (let j = i + 1; j < dots.length; j++) {
      const a = dots[i], b = dots[j]; let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d >= APART) continue;
      touching = true;
      if (d < 1e-6) { dx = Math.cos(b.home); dy = Math.sin(b.home); d = 1; }
      const push = (APART - d) / 2 + .02;
      shift(a, -dx / d * push, -dy / d * push); shift(b, dx / d * push, dy / d * push);
    }
    if (!touching) break;
  }
  return dots.map(p => [p.x, p.y]);
}

const THEMES = {
  /* Paper target: teams close in on the bull, rings vanish as time runs out. */
  target: {
    words: { joined: "on the range", in: "You\u2019re on the range", ready: "Fingers on the target", buzz: "Hit the target to answer", shot: x => `Shot ${x.toFixed(1)}`, shots: "Shots are in", shotsub: "Furthest first. Watch the target.", guess: "Take the shot" },
    mount(card) { card.innerHTML = targetSVG(); this.el = card; this.marks = new Map(); },
    place(items) {
      const g = $(".marks", this.el), keep = new Set(items.map(m => m.key));
      for (const [k, el] of this.marks) if (!keep.has(k)) { el.remove(); this.marks.delete(k); }
      const spots = items.length && items.every(m => m.score != null) ? spreadMarks(items) : items.map(m => polar(m.v < 0 ? 1.05 : 1 - m.v, m.a));
      items.forEach((m, i) => {
        let el = this.marks.get(m.key); const [x, y] = spots[i];
        if (!el) { el = document.createElementNS("http://www.w3.org/2000/svg", "g"); el.setAttribute("class", "mark"); el.innerHTML = marker(m.t); g.append(el); this.marks.set(m.key, el); }
        el.style.transform = `translate(${x}px,${y}px)`;
      });
    },
    clock(frac, label) {
      const on = frac == null ? 10 : Math.ceil(frac * 10), mid = $(".mid", this.el);
      this.el.querySelectorAll(".ring").forEach(r => r.classList.toggle("off", +r.dataset.i <= 10 - on));
      mid.toggleAttribute("hidden", label == null); if (label != null) $(".midnum", this.el).textContent = label;
    },
    buzzer: hit => targetSVG().replace("</svg>", hit ? '<circle class="hole" r="9"/></svg>' : "</svg>")
  },
  /* Columns: every team is a column that grows, the clock is a solid dial that empties. */
  classic: {
    idleScores: true,
    words: { joined: "in", in: "You\u2019re in", ready: "Fingers on buzzers", buzz: "Buzz to answer", shot: x => `${Math.round(x / 10.9 * 100)}% close`, shots: "Guesses are in", shotsub: "Furthest first. Watch the big screen.", guess: "Send guess" },
    mount(card) {
      card.innerHTML = `<svg class="dial" viewBox="-110 -110 220 220" aria-hidden="true"><circle r="92" fill="none" stroke="#000" stroke-width="5"/><circle class="hand" r="44" fill="none" stroke="#000" stroke-width="88" pathLength="100" stroke-dasharray="100 100" transform="rotate(-90)"/><circle class="hub" r="36" fill="#fff"/><text class="midnum" dy="16" text-anchor="middle" font-size="46" font-weight="800"></text></svg><div class="cols"></div>`;
      this.el = card; this.cols = new Map(); this.has = false;
    },
    place(items) {
      const box = $(".cols", this.el), keep = new Set(items.map(m => m.key)); this.has = items.length > 0;
      for (const [k, el] of this.cols) if (!keep.has(k)) { el.remove(); this.cols.delete(k); }
      items.forEach((m, i) => {
        let el = this.cols.get(m.key);
        if (!el) { el = document.createElement("div"); el.className = "col"; el.style.setProperty("--c", m.t.color); el.innerHTML = `<svg viewBox="-14.5 -14.5 29 29" aria-hidden="true">${avatar(m.t, 12)}</svg>`; el.style.height = "17%"; box.append(el); this.cols.set(m.key, el); el.offsetHeight; }
        if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);      // columns stand in the order given
        el.style.height = 17 + 79 * Math.max(0, Math.min(1, m.v)) + "%";
      });
    },
    clock(frac, label) {
      const cols = this.has && label == null; $(".dial", this.el).style.opacity = cols ? 0 : 1; $(".cols", this.el).style.opacity = cols ? 1 : 0;
      $(".hand", this.el).setAttribute("stroke-dasharray", `${(frac == null ? 1 : frac) * 100} 100`);
      $(".hub", this.el).toggleAttribute("hidden", label == null); $(".midnum", this.el).textContent = label ?? "";
    },
    buzzer: hit => `<svg viewBox="-110 -110 220 220" aria-hidden="true"><circle r="104" fill="#000"/><circle r="90" fill="${hit ? "#1fbf75" : "#ff4b3e"}"/><text dy="15" text-anchor="middle" font-size="44" font-weight="800" fill="#000">${hit ? "First" : "Buzz"}</text></svg>`
  }
};
