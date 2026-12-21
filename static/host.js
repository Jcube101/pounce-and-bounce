"use strict";
let S = null, key = store.get("quiz.host"), sheet = false, toast, busy = false, custom = {}, arm = "", armT;
function say(m) { const e = $("#msg"); e.textContent = m; e.hidden = false; clearTimeout(toast); toast = setTimeout(() => e.hidden = true, 3500); }
const T = id => S.teams.find(t => t.id === id) || { name: "Team", color: "#ccc" };
async function act(a, body = {}) {
  if (busy) return; busy = true;
  try { await post("/api/host", { a, step: S.step, ...body }, key); return true; } catch (e) { say(e.message); } finally { busy = false; }
}
const B = (label, a, cls = "go", extra = "") => `<button class="${cls}" data-a="${a}" ${extra}>${esc(label)}</button>`;
const judge = (list, a) => list.length ? list.map(x => `<div class="row">${pip(T(x.team))}<div class="g"><b>${esc(x.text)}</b><small>${esc(T(x.team).name)}${x.value ? `, locked for ${x.value}` : ""}</small></div><div class="yn"><button class="y ${x.ok ? "on" : ""}" data-a="${a}" data-team="${x.team}" data-ok="1" aria-label="Right" aria-pressed="${!!x.ok}">✓</button><button class="x ${x.ok === false ? "on" : ""}" data-a="${a}" data-team="${x.team}" data-ok="" aria-label="Wrong" aria-pressed="${x.ok === false}">✕</button></div></div>`).join("") : `<p>Nobody sent one.</p>`;
const QA = p => `${p.q ? `<p class="q">${esc(p.q)}</p>` : ""}${p.answer != null ? `<div class="a"><b>${esc(p.answer)}</b>${p.note ? `<small>${esc(p.note)}</small>` : ""}</div>` : ""}`;
const list = (ids, all) => all.map(t => `<div class="row">${pip(t)}<div class="g">${esc(t.name)}${t.here ? "" : `<small class="off">Phone not connected</small>`}</div><b>${ids.includes(t.id) ? "In" : "Waiting"}</b></div>`).join("");
const timerBtns = secs => S.timer ? `<div class="two">${B("Add 15 seconds", "addtime", "alt")}${B("Close now", "close", "alt")}</div>` : `${B("Start timer", "timer")}${B("Close without timer", "close", "alt")}`;

function view() {
  const p = S.play, r = S.round; let m = "", f = "", w = "";
  if (S.phase === "lobby") {
    w = `${esc(S.title)} <small>Lobby</small>`; m = `<h2>${S.teams.length} team${S.teams.length === 1 ? "" : "s"} joined</h2>` + (S.teams.length ? S.teams.map(t => `<div class="row">${pip(t)}<div class="g"><b>${esc(t.name)}</b><small>Team code ${t.code}${t.here ? "" : ", phone not connected"}</small></div>${B("Remove", "remove", "alt", `data-team="${t.id}"`)}</div>`).join("") : `<p>Teams join at ${esc(S.join)}</p>`); m += S.warnings.map(x => `<p class="off">${esc(x)}</p>`).join(""); f = B("Start the quiz", "next");
  } else if (S.phase === "intro") { w = `Round ${r.n}: ${r.title}`; m = `<h2>${esc(r.title)}</h2><p>${esc(r.blurb)}</p><ul>${r.rules.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`; f = B("Start round", "next"); }
  else if (S.phase === "scores") { w = `After round ${r.n}`; m = scores(true); f = B("Next round", "next"); }
  else if (S.phase === "final") { w = "Final scores"; m = scores(true); }
  else {
    w = `${r.title} <small>${p.n} of ${p.of}</small>`;
    if (r.type === "theme") {
      if (p.stage === "open") { m = QA(p) + `<p>Link answer: <b>${esc(p.link)}</b></p>` + list(p.answered, S.teams); f = timerBtns(); }
      if (p.stage === "judge") { m = QA(p) + judge(p.marks, "mark"); f = B("Reveal and score", "next"); }
      if (p.stage === "revealed") { m = QA(p) + `<p>${p.links.length} link${p.links.length === 1 ? "" : "s"} locked in.</p>`; f = B(p.last ? "Last call for the link" : "Next question", "next"); }
      if (p.stage === "link") { m = `<h2>Link: ${esc(p.link)}</h2>` + list(p.linked, S.teams); f = timerBtns(); }
      if (p.stage === "linkjudge") { m = `<h2>Link: ${esc(p.link)}</h2>` + judge(p.links, "linkmark"); f = B("Reveal and score the link", "next"); }
      if (p.stage === "linkdone") { m = `<h2>${esc(p.link)}</h2>` + scores(); f = B("Show scores", "next"); }
    } else if (r.type === "pounce") {
      if (p.stage === "open") { m = `<h2>Direct: ${esc(T(p.direct).name)}</h2>` + QA(p) + list(p.pounced, S.teams.filter(t => t.id !== p.direct)); f = S.timer ? `<div class="two">${B("Add 15 seconds", "addtime", "alt")}${B("Close pounce", "close", "alt")}</div>` : B("Start pounce timer", "timer") + B("Close pounce", "close", "alt"); }
      if (p.stage === "bounce") { m = `<h2>${esc(T(p.now).name)} to answer</h2>` + QA(p); f = `<div class="two">${B("Right", "right", "go y")}${B("Wrong or pass", "wrong", "go x")}</div>` + B(S.timer ? "Restart 20 seconds" : "Start 20 seconds", "timer", "alt"); }
      if (p.stage === "judge") { m = QA(p) + `<h2>Pounces</h2>` + judge(p.pounces, "mark"); f = B("Reveal and score", "next"); }
      if (p.stage === "revealed") { m = QA(p) + scores(); f = B("Next question", "next"); }
    } else if (r.type === "rapid") {
      m = QA(p);
      if (p.stage === "ready") f = B("Show the picture", "go");
      if (p.stage === "running") { m += `<p>Buzzers are live.</p>`; f = B("Nobody got it, reveal", "reveal", "alt"); }
      if (p.stage === "buzzed") { m += `<h2>${esc(T(p.buzzes[0].team).name)} buzzed</h2>` + p.buzzes.slice(1).map(b => `<p>${esc(T(b.team).name)} was ${(b.ms / 1000).toFixed(2)}s behind</p>`).join(""); f = `<div class="two">${B("Right", "right", "go y")}${B("Wrong", "wrong", "go x")}</div>`; }
      if (p.stage === "revealed") { m += `<p>${p.won ? `${esc(T(p.won).name)} won ${p.gained}.` : "Nobody got it."}</p>`; f = B("Next picture", "next"); }
      if (p.image) m = `<img class="pic" alt="" src="${p.image}?k=${key}">` + m;
    } else if (r.type === "shot") {
      if (p.stage === "board") { m = `<h2>${esc(T(p.turn).name)} to choose</h2><p>They pick on their phone, or tap it for them.</p><div class="cells">${p.topics.map(t => `<div><span>${esc(t)}</span>${p.levels.map(l => { const c = p.cells.find(c => c.topic === t && c.points === l); return `<button class="sq" data-a="pick" data-topic="${esc(t)}" data-points="${l}" ${c && !c.used ? "" : "disabled style='opacity:.25'"}>${l}</button>`; }).join("")}</div>`).join("")}</div>`; }
      if (p.stage === "asking") { m = `<h2>${esc(T(p.turn).name)}: ${esc(p.picked.topic)} for ${p.picked.points}</h2>` + QA(p); f = `<div class="two">${B("Right", "right", "go y")}${B("Wrong", "wrong", "go x")}</div>` + B(S.timer ? "Restart 30 seconds" : "Start 30 seconds", "timer", "alt"); }
      if (p.stage === "revealed") { m = QA(p) + scores(); f = B(p.n === p.of ? "Show scores" : "Next team", "next"); }
    } else {
      if (p.stage === "wager") { m = `<h2>${esc(p.topic)}</h2>` + QA(p) + S.teams.map(t => `<div class="row">${pip(t)}<div class="g">${esc(t.name)}</div><span class="n">${p.wagers[t.id] ?? "Waiting"}</span></div>`).join(""); f = timerBtns(); }
      if (p.stage === "guess") { m = QA(p) + list(p.in, S.teams); f = timerBtns(); }
      if (p.stage === "shots") { m = QA(p) + p.shots.map((s, i) => `<div class="row" style="${i < p.shown ? "" : "opacity:.5"}">${pip(T(s.team))}<div class="g">${esc(T(s.team).name)}<small>${i < p.shown ? "On screen" : "Not shown yet"}</small></div><span class="n">${Number(s.guess).toLocaleString("en-IN")}</span></div>`).join(""); f = B(p.shown < p.total ? `Show shot ${p.shown + 1} of ${p.total}` : "Reveal answer and score", "next"); }
      if (p.stage === "revealed") { m = QA(p) + scores(); f = B("Final scores", "next"); }
    }
  }
  $("#where").innerHTML = w; $("main").innerHTML = m; $("footer").hidden = false;
  $("footer>div").innerHTML = f + `<div class="two">${B("Undo last step", "undo", "alt", S.can_undo ? "" : "disabled")}${B(S.board ? "Hide scoreboard" : "Show scoreboard", "board", "alt" + (S.board ? " on" : ""), S.phase === "lobby" ? "disabled" : "")}</div>`;
  if (sheet) tools();
}
const scores = ranked => (ranked ? [...S.teams].sort((a, b) => b.score - a.score) : S.teams).map(t => `<div class="row">${pip(t)}<div class="g">${esc(t.name)}</div><span class="n">${num(t.score)}</span></div>`).join("");
function tools() {
  const foc = document.activeElement && document.activeElement.dataset.c;
  $("#sheet>div").innerHTML = `<button class="go" id="close">Back to the game</button><h2>Adjust scores</h2>${S.teams.map(t => `<div><div class="row" style="border:0">${pip(t)}<div class="g"><b>${esc(t.name)}</b><small>Team code ${t.code}</small></div><span class="n">${num(t.score)}</span></div><div style="display:grid;grid-template-columns:1fr 1fr 1.5fr 1.2fr;gap:6px">${B("+10", "adjust", "alt", `data-team="${t.id}" data-pts="10"`)}${B("−5", "adjust", "alt", `data-team="${t.id}" data-pts="-5"`)}<input data-c="${t.id}" inputmode="text" placeholder="e.g. -20" aria-label="Custom points for ${esc(t.name)}" value="${esc(custom[t.id] || "")}">${B("Apply", "custom", "alt", `data-team="${t.id}"`)}</div>${B(arm === "drop" + t.id ? "Tap again to remove" : "Remove team", "drop", "alt warn", `data-team="${t.id}" style="width:100%;margin-top:6px"`)}</div>`).join("")}
  <h2>Recent points</h2>${S.log.length ? S.log.map(l => `<div>${signed(l.pts)} ${esc(T(l.team).name)}, ${esc(l.why)}</div>`).join("") : "<p>None yet.</p>"}
  <h2>Jump to a round</h2><div class="cells">${S.roundlist.map((x, i) => B(arm === "goto" + i ? "Tap again to jump" : `${i + 1}. ${x}`, "goto", "alt", `data-r="${i}"`)).join("")}</div><p>Scores stay as they are. Undo brings you back.</p>
  <h2>Live quiz</h2><div class="cells">${S.quizzes.map(q => B(q.slug === S.slug ? `${q.title} (live)` : arm === "sw" + q.slug ? "Tap again to make it live" : q.title, "switch", "alt" + (q.slug === S.slug ? " on" : ""), `data-slug="${esc(q.slug)}" ${q.slug === S.slug ? "disabled" : ""}`)).join("")}</div><p>Teams join again when you switch. Each quiz keeps its own scores.</p><a class="alt" style="display:grid;place-items:center;color:#000" href="/admin">Add or manage quizzes</a>
  <h2>Reset</h2>${B(arm === "keep" ? "Tap again to clear all scores" : "Restart, keep the teams", "keep", "alt warn")}${B(arm === "wipe" ? "Tap again to erase everything" : "Full reset, remove teams and scores", "wipe", "alt warn")}<p>Use the full reset after testing. Everyone’s phone goes back to the join page.</p>`;
  if (foc) { const i = $(`[data-c="${foc}"]`); i && i.focus(); }
}
document.addEventListener("input", e => { if (e.target.dataset.c) custom[e.target.dataset.c] = e.target.value; });
document.addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b || !S) return; const d = b.dataset, a = d.a;
  if (b.id === "menu") { sheet = true; $("#sheet").hidden = false; tools(); return $("#sheet").scrollTo(0, 0); }
  if (b.id === "close") { sheet = false; $("#sheet").hidden = true; return; }
  if (!a) return;
  const sure = k => { if (arm === k) { arm = ""; return true; } arm = k; clearTimeout(armT); armT = setTimeout(() => { arm = ""; sheet && tools(); }, 4000); tools(); return false; };
  if (a === "mark" || a === "linkmark") return act(a, { team: d.team, ok: !!d.ok });
  if (a === "board") return act("board", { on: !S.board });
  if (a === "remove") return act("remove", { team: d.team });
  if (a === "pick") return act("pick", { topic: d.topic, points: +d.points });
  if (a === "adjust") return act("adjust", { team: d.team, pts: +d.pts });
  if (a === "custom") { const v = (custom[d.team] || "").replace("\u2212", "-").trim(); if (!v) return say("Enter the points first"); await act("adjust", { team: d.team, pts: v }); custom[d.team] = ""; return tools(); }
  if (a === "drop") { if (sure("drop" + d.team) && await act("remove", { team: d.team })) say("Team removed"); return; }
  if (a === "goto") { if (sure("goto" + d.r)) { await act("goto", { r: +d.r }); sheet = false; $("#sheet").hidden = true; } return; }
  if (a === "keep" || a === "wipe") { if (sure(a)) { await act("reset", { keep_teams: a === "keep" }); sheet = false; $("#sheet").hidden = true; say(a === "keep" ? "Scores cleared" : "Everything erased"); } return; }
  if (a === "switch") { if (sure("sw" + d.slug)) { await act("switch", { slug: d.slug }); sheet = false; $("#sheet").hidden = true; } return; }
  act(a);
});
setInterval(() => { const l = left(S); $("#t").textContent = l == null ? "" : Math.ceil(l); }, 200);
function start() {
  $("#pin").hidden = true;
  connect({ role: "host", key, onState: s => { S = s; view(); }, onLink: ok => $("#off").hidden = ok, onDenied: () => { store.set("quiz.host", null); $("#pin").hidden = false; } });
}
$("#pin").onsubmit = async e => { e.preventDefault(); try { key = (await post("/api/pin", { pin: $("#pin input").value.trim() })).key; store.set("quiz.host", key); start(); } catch (x) { say(x.message); } };
key ? start() : $("#pin").hidden = false; keepAwake();
