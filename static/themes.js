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

const THEMES = {
  /* Paper target: teams close in on the bull, rings vanish as time runs out. */
  target: {
    words: { joined: "on the range", in: "You\u2019re on the range", ready: "Fingers on the target", buzz: "Hit the target to answer", shot: x => `Shot ${x.toFixed(1)}`, shots: "Shots are in", shotsub: "Furthest first. Watch the target.", guess: "Take the shot" },
    mount(card) { card.innerHTML = targetSVG(); this.el = card; this.marks = new Map(); },
    place(items) {
      const g = $(".marks", this.el), keep = new Set(items.map(m => m.key));
      for (const [k, el] of this.marks) if (!keep.has(k)) { el.remove(); this.marks.delete(k); }
      for (const m of items) {
        let el = this.marks.get(m.key); const [x, y] = polar(m.v < 0 ? 1.05 : 1 - m.v, m.a);
        if (!el) { el = document.createElementNS("http://www.w3.org/2000/svg", "g"); el.setAttribute("class", "mark"); el.innerHTML = marker(m.t); g.append(el); this.marks.set(m.key, el); }
        el.style.transform = `translate(${x}px,${y}px)`;
      }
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
