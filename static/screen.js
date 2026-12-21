"use strict";
let S = null, key = store.get("quiz.host"), lastHTML = "", pic = null;
const T = id => S.teams.find(t => t.id === id) || { name: "Team", color: "#fff", id };
const order = [];                                   // stable angle per team
const angleOf = id => { let i = order.indexOf(id); if (i < 0) i = order.push(id) - 1; return i * 137.5 + 25; };

const scoreMarks = () => {
  const top = Math.max(100, ...S.teams.map(t => t.score * 1.05));
  return S.teams.map(t => ({ key: t.id, t, a: angleOf(t.id), v: t.score < 0 ? -1 : Math.min(.95, t.score / top) }));
};
const rings = (f, l) => theme.clock(f, l);
function show(html) {
  if (html === lastHTML) return; lastHTML = html; $("#main").innerHTML = html; pic = null; fit();
}
function fit() {
  document.querySelectorAll(".fit").forEach(b => {
    const p = b.firstElementChild, u = $("#stage").clientWidth / 100; let f = 4.3;
    if (!b.clientHeight) return;
    do { p.style.fontSize = f * u + "px"; f -= .1; } while (p.scrollHeight > b.clientHeight && f > 1.4);
  });
}
const now = (t, words) => `<div class="now" style="--c:${t.color}">${esc(words.replace("%", t.name))}</div>`;
const Q = p => `<div class="fit"><p>${esc(p.q)}</p></div>`;
const reveal = p => `<div class="ans">${esc(p.answer)}</div>${p.note ? `<p class="note">${esc(p.note)}</p>` : ""}${p.q ? `<p class="small">${esc(p.q)}</p>` : ""}`;
const table = rows => `<table style="--k:${Math.min(1, (rows[0] && rows[0].sub ? 5 : 6.4) / rows.length)}">${rows.map(r => `<tr><td>${pip(r.t)}</td><td>${esc(r.t.name)}${r.sub ? `<span class="sub">${esc(r.sub)}</span>` : ""}</td><td>${r.v}</td></tr>`).join("")}</table>`;

function strip(cls = () => "") {
  $("#strip").innerHTML = S.teams.slice().sort((a, b) => a.name.localeCompare(b.name)).map(t => `<div class="chip ${cls(t.id)}" style="--c:${t.color}"><span>${esc(t.name)}</span><b>${num(t.score)}</b></div>`).join("");
}
const board = title => { show(`<h2>${esc(title)}</h2>${table(S.teams.map(t => ({ t, v: num(t.score) })))}`); };

function draw() {
  const p = S.play, r = S.round, b = document.body; let big = false, wide = false, m = [], cls, stripOn = true;
  S.teams.slice().sort((a, b) => a.id < b.id ? -1 : 1).forEach(t => angleOf(t.id));
  const head = r && p ? `<div class="meta"><span>${esc(r.title)}</span><span>${p.n} of ${p.of}</span>` : "";
  if (S.phase === "lobby") {
    m = S.teams.map(t => ({ key: t.id, t, a: angleOf(t.id), v: .15 })); stripOn = false;
    show(`<div class="logo" style="font-size:calc(var(--u)*${S.title.length < 6 ? 17 : S.title.length < 13 ? 9.5 : S.title.length < 26 ? 7 : 5})">${esc(S.title)}</div><p style="font-size:1.6em">${esc(S.tagline)}</p><div class="join"><img alt="QR code to join" src="/api/qr?u=${encodeURIComponent(S.join)}"><p>One phone per team<strong>${esc(S.join.replace(/^https?:\/\//, ""))}</strong>${S.teams.length ? `${S.teams.length} team${S.teams.length > 1 ? "s" : ""} ${theme.words.joined}` : "Waiting for the first team"}</p></div>`);
  } else if (S.board || S.phase === "scores") { big = true; stripOn = false; m = scoreMarks(); board(S.phase === "scores" ? `After ${r.title}` : "Scores"); }
  else if (S.phase === "final") {
    big = true; stripOn = false; m = scoreMarks(); const w = S.teams.filter(t => t.rank === 1);
    board(w.length > 1 ? `${w.map(t => t.name).join(" and ")} share it` : w.length ? `${w[0].name} wins` : "The end");
  } else if (S.phase === "intro") {
    m = scoreMarks(); show(`<div class="meta">Round ${r.n} of ${S.rounds}</div><h1>${esc(r.title)}</h1><p style="font-size:1.75em;font-weight:600">${esc(r.blurb)}</p><ul class="rules">${r.rules.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`);
  } else if (r.type === "theme") {
    const link = p.link_value ? `<span>Hidden link: ${p.link_value} points if you lock it now</span>` : "";
    if (p.stage === "open") { show(head + link + "</div>" + Q(p)); cls = i => p.answered.includes(i) ? "in" : ""; }
    else if (p.stage === "judge") { show(head + "</div>" + Q(p) + `<div class="now" style="--c:#fff">Answers are in</div>`); cls = i => p.answered.includes(i) ? "in" : "dim"; }
    else if (p.stage === "revealed") { show(head + link + "</div>" + reveal(p) + `<div class="five" style="margin-top:auto">${p.so_far.map(x => `<span>${esc(x)}</span>`).join("")}</div>`); cls = i => p.results[i] ? "good" : "bad"; }
    else if (p.stage === "linkdone") { show(`<div class="meta">The hidden link</div><div class="ans" style="font-size:calc(var(--u)*8)">${esc(p.link)}</div><div class="five">${p.so_far.map(x => `<span>${esc(x)}</span>`).join("")}</div>`); cls = i => { const l = p.links.find(l => l.team === i); return l ? (l.ok ? "good" : "bad") : "dim"; }; }
    else { show(`<div class="meta">The hidden link</div><h1>${p.stage === "link" ? "What links these?" : "Links are in"}</h1><div class="five" style="font-size:1.4em">${p.so_far.map(x => `<span style="font-size:calc(var(--u)*4)">${esc(x)}</span>`).join("")}</div>`); cls = i => p.linked.includes(i) ? "in" : ""; }
  } else if (r.type === "pounce") {
    if (p.stage === "open") { show(head + `<span>${p.pounce_count} pounced</span></div>` + now(T(p.direct), "Direct to %") + Q(p)); }
    else if (p.stage === "bounce") { show(head + "</div>" + now(T(p.now), p.now === p.direct ? "% to answer" : "Bounces to %") + Q(p)); cls = i => i === p.now ? "in" : p.passed.includes(i) || p.pounced.includes(i) ? "dim" : ""; }
    else if (p.stage === "judge") show(head + "</div>" + Q(p) + `<div class="now" style="--c:#fff">Checking the pounces</div>`);
    else { show(head + "</div>" + reveal(p)); cls = i => { const x = p.pounces.find(x => x.team === i); return x ? (x.ok ? "good" : "bad") : i === p.won ? "good" : ""; }; }
  } else if (r.type === "rapid") {
    if (p.stage === "ready") show(head + `</div><h1>${esc(theme.words.ready)}</h1><p style="font-size:1.75em">${p.values[0]} points, and falling.</p><img alt="" src="${p.preload}?k=${key}" style="width:1px;height:1px;opacity:0">`);
    else {
      const id = p.image + p.n;
      if (!pic || pic.id !== id) { show(head + `</div><div id="pic" data-n="${p.n}"></div>`); startPic(id, p); }
      let o = $("#over"); if (o) o.remove();
      if (p.stage !== "running") $("#pic").insertAdjacentHTML("beforeend", p.stage === "buzzed" ? `<div id="over" class="big-ans" style="background:${T(p.buzzes[0].team).color};color:#000">${esc(T(p.buzzes[0].team).name)}</div>` : `<div id="over" class="big-ans">${esc(p.answer)}</div>`);
    }
    cls = i => p.won === i ? "good" : p.out.includes(i) ? "bad" : p.stage === "buzzed" && p.buzzes[0].team === i ? "in" : "";
  } else if (r.type === "shot") {
    const t = T(p.turn); cls = i => i === p.turn ? (p.result ? (p.result === "right" ? "good" : "bad") : "in") : "";
    if (p.stage === "board") {
      wide = true;
      show(head + "</div>" + now(t, "%, pick your question") + `<div class="grid">${p.topics.map(tp => `<div class="t">${esc(tp)}</div>` + p.levels.map(l => { const c = p.cells.find(c => c.topic === tp && c.points === l); return `<div class="c ${!c ? "none" : c.used ? "used" : ""}">${l}</div>`; }).join("")).join("")}</div>`);
    } else {
      const tag = `<span>${esc(p.picked.topic)} for ${p.picked.points}</span></div>`;
      show(head + tag + (p.stage === "asking" ? now(t, "%") + Q(p) : reveal(p) + now(t, p.result === "right" ? `% wins ${p.picked.points}` : `% loses ${p.picked.points}`)));
    }
  } else if (r.type === "last") {
    cls = i => p.in.includes(i) ? "in" : "";
    if (p.stage === "wager") show(`<div class="meta">${esc(r.title)}</div><h1>${esc(p.topic)}</h1><p style="font-size:1.9em">Set your wager. You’ll see the question after.</p>`);
    else if (p.stage === "guess") show(`<div class="meta">${esc(r.title)}</div>` + Q(p));
    else {
      big = true; stripOn = false; m = p.shots.map(s => ({ key: "s" + s.team, t: T(s.team), v: 1 - s.r, a: s.angle }));
      const rows = p.shots.slice().reverse().map(s => ({ t: T(s.team), sub: `${theme.words.shot(s.ring)}, wagered ${p.wagers[s.team] || 0}`, v: Number(s.guess).toLocaleString("en-IN") }));
      if (p.stage === "revealed") show(`<div><div class="ans">${esc(p.answer)}</div><p class="note">${esc(p.winners.map(i => T(i).name).join(" and ") || "Nobody")} takes it</p></div>` + table(rows.map((x, i) => ({ ...x, sub: `${theme.words.shot(p.shots.find(s => s.team === x.t.id).ring)}, wager ${signed(p.delta[x.t.id] || 0)}` }))));
      else show(`<h2>${p.shown ? "Closing in" : theme.words.shots}</h2>` + (rows.length ? table(rows) : `<p style="font-size:1.6em">Furthest first.</p>`));
    }
  }
  b.classList.toggle("big", big); b.classList.toggle("wide", wide); b.classList.toggle("lobby", S.phase === "lobby"); theme.place(m.length || !theme.idleScores || S.phase === "lobby" || big ? m : scoreMarks()); $("#strip").hidden = !stripOn; if (stripOn) strip(cls); fit(); clock();
}

/* Picture reveal */
function startPic(id, p) {
  const img = new Image(); img.src = `${p.image}?k=${key}`; img.alt = ""; pic = { id, img, effect: p.effect };
  if (p.effect === "pixel") { pic.cv = document.createElement("canvas"); $("#pic").append(pic.cv); } else $("#pic").append(img);
}
function elapsed() { const p = S.play; return p.elapsed + (p.stage === "running" ? (performance.now() - S.at) / 1000 : 0); }
function paintPic() {
  const p = S.play, total = p.values.length * p.each, k = p.stage === "revealed" ? 1 : Math.min(1, elapsed() / total), h = 1 - k;
  if (pic.effect === "zoom") { pic.img.style.transformOrigin = `${p.focus[0]}% ${p.focus[1]}%`; pic.img.style.transform = `scale(${1 + 13 * h ** 1.6})`; }
  else if (pic.effect === "pixel") {
    if (!pic.img.complete || !pic.img.naturalWidth) return;
    const box = $("#pic"), ar = box.clientHeight / box.clientWidth, w = Math.round(k >= 1 ? 1280 : 5 + 75 * k ** 1.9);
    if (pic.w === w) return; pic.w = w; const c = pic.cv, hgt = Math.max(2, Math.round(w * ar)); c.width = w; c.height = hgt; c.style.imageRendering = "pixelated";
    const iw = pic.img.naturalWidth, ih = pic.img.naturalHeight, s = Math.max(w / iw, hgt / ih), x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(pic.img, (w - iw * s) / 2, (hgt - ih * s) / 2, iw * s, ih * s);
  } else { pic.img.style.transform = `scale(${1 + .3 * h})`; pic.img.style.filter = h > 0 ? `blur(${(h ** 1.4 * $("#stage").clientWidth / 18).toFixed(1)}px)` : "none"; }
}
function clock() {
  if (!S || !theme) return; const p = S.play, l = left(S);
  if (S.phase === "play" && !S.board && S.round.type === "rapid" && p.stage !== "ready") {
    if (pic) paintPic();
    if (p.stage === "buzzed" && l != null) return rings(l / S.timer.len, Math.ceil(l));
    const total = p.values.length * p.each, e = elapsed();
    return p.stage === "revealed" ? rings(null, p.won ? p.gained : 0) : rings(Math.max(.1, 1 - e / total), p.values[Math.min(p.values.length - 1, Math.floor(e / p.each))]);
  }
  if (l != null && !S.board) rings(l / S.timer.len, Math.ceil(l)); else rings(null, null);
}
(function loop() { clock(); requestAnimationFrame(loop); })();
addEventListener("resize", () => S && fit());
document.fonts && document.fonts.ready.then(() => fit());

function start() {
  $("#pin").hidden = true;
  connect({ role: "screen", key, onState: s => { S = s; if (useTheme(s.theme)) { theme.mount($("#card")); lastHTML = ""; } document.title = s.title + " projector"; draw(); }, onLink: ok => $("#off").hidden = ok, onDenied: () => { store.set("quiz.host", null); $("#pin").hidden = false; } });
}
$("#pin").onsubmit = async e => {
  e.preventDefault();
  try { key = (await post("/api/pin", { pin: $("#pin input").value.trim() })).key; store.set("quiz.host", key); start(); } catch (x) { $("#pin p").textContent = x.message; }
};
$("#full").onclick = () => document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
document.addEventListener("fullscreenchange", () => $("#full").hidden = !!document.fullscreenElement);
key ? start() : $("#pin").hidden = false; keepAwake();
