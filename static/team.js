"use strict";
let S = null, key = store.get("quiz.team"), sig = "", drafts = {}, editing = "", linking = false, sel = null, sent = "", needCode = false;
let toast, party = null;
function cheer(won) {                             // one burst of confetti for the winning team
  if (won && !party) party = confetti(S.teams.map(t => t.color), "burst");
  if (!won && party) { party(); party = null; }
}
function say(m) { const e = $("#msg"); e.textContent = m; e.hidden = false; clearTimeout(toast); toast = setTimeout(() => e.hidden = true, 4000); }
const main = $("main");
const T = id => S.teams.find(t => t.id === id) || { name: "Another team", color: "#fff" };
const dk = k => `${S.round.n}.${S.play.n}.${k}`;
const move = async (kind, body = {}) => { try { await post("/api/team", { kind, step: S.step, ...body }, key); navigator.vibrate && navigator.vibrate(30); return true; } catch (e) { say(e.message); return false; } };

let info = { title: "Quiz", tagline: "", theme: { name: "classic" } };
function look(x) { useTheme(x.theme); document.title = x.title; $("meta[name=theme-color]").content = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim(); }
async function joinForm(msg) {
  cheer(false); S = null; try { info = await (await fetch("/api/info", { cache: "no-store" })).json(); } catch {} look(info);
  sig = ""; $("header").hidden = true; const n = drafts.name || "";
  main.innerHTML = `<div class="logo" style="font-size:${info.title.length < 6 ? 104 : info.title.length < 14 ? 60 : 42}px">${esc(info.title)}</div><p class="lead">One phone per team. Pick a team name.</p>
  <form id="join"><div><label for="name">Team name</label><input id="name" maxlength="22" autocomplete="off" value="${esc(n)}" required></div>
  <div id="codebox" ${needCode ? "" : "hidden"}><label for="code">4-digit team code</label><input id="code" inputmode="numeric" maxlength="4" autocomplete="off"></div><button class="go">Join the quiz</button></form>
  <button class="ghost" id="back" ${needCode ? "hidden" : ""}>Rejoin with a team code</button>`;
  if (msg) say(msg);
  $("#back").onclick = () => { needCode = true; $("#codebox").hidden = false; $("#back").hidden = true; };
  $("#join").onsubmit = async e => {
    e.preventDefault(); drafts.name = $("#name").value;
    try { key = (await post("/api/join", { name: $("#name").value, code: $("#code").value })).key; store.set("quiz.team", key); drafts = {}; needCode = false; start(); }
    catch (x) { say(x.message); if (/team code/.test(x.message)) { $("#codebox").hidden = false; $("#back").hidden = true; } }
  };
}
const wait = (h, p = "Watch the big screen.") => `<h1>${esc(h)}</h1><p class="lead">${esc(p)}</p>`;
const bar = () => S.timer ? `<div class="time"><i></i></div>` : "";
const field = (id, label, btn, mode = "text", ph = "") => `<form data-f="${id}"><div><label for="${id}">${esc(label)}</label><input id="${id}" ${mode === "num" ? 'inputmode="decimal"' : 'maxlength="120"'} autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(ph)}" value="${esc(drafts[dk(id)] || "")}"></div><button class="go">${esc(btn)}</button></form>`;
const locked = (label, v, change) => `<div class="locked">${esc(label)}<b>${esc(v)}</b></div>${change ? `<button class="ghost" data-edit="${change}">Change it</button>` : ""}`;
const result = (ok, pts, none) => none ? `<div class="res">${esc(none)}</div>` : `<div class="res ${ok ? "good" : "bad"}">${ok ? "Right" : "Wrong"} ${signed(pts)}</div>`;

function linkBox(p) {
  if (p.my_link) return `<div class="link"><p class="quiet">Link locked in for ${p.my_link_value}</p><div class="locked"><b>${esc(p.my_link)}</b></div></div>`;
  if (!p.link_value) return "";
  if (!linking && p.stage !== "link") return `<div class="link"><button class="ghost" id="openlink">Lock in the hidden link for ${p.link_value}</button></div>`;
  return `<div class="link">${field("link", "What links the answers? One try only", `Lock in for ${p.link_value}`)}<p class="quiet">${p.link_wrong ? `Wrong costs ${Math.abs(p.link_wrong)}.` : ""}</p></div>`;
}
function body() {
  const p = S.play, me = S.me, r = S.round;
  if (S.phase === "lobby") return wait(theme.words.in, "The host will start soon. Keep this page open.") + `<p class="quiet">Your team code is <b>${me.code}</b>. You’ll need it if you switch phones.</p>`;
  if (S.phase === "intro") return wait(r.title, r.blurb);
  if (S.phase === "scores") return wait(`You’re ${place(me.rank)}`, `${num(me.score)} points after round ${r.n}.`);
  if (S.phase === "final") return wait(me.rank === 1 ? "You won" : `You finished ${place(me.rank)}`, `${num(me.score)} points.`);
  if (r.type === "theme") {
    if (p.stage === "open") return bar() + (p.mine && editing !== dk("answer") ? locked("Your answer", p.mine, "answer") : field("answer", `Question ${p.n}: your answer`, "Send answer")) + linkBox(p);
    if (p.stage === "judge") return (p.mine ? locked("Your answer", p.mine) : wait("No answer sent")) + linkBox(p);
    if (p.stage === "revealed") return result(p.results[me.id], p.results[me.id] ? p.pts : 0, p.mine ? "" : "No answer sent") + linkBox(p);
    if (p.stage === "link") return bar() + (p.my_link ? "" : wait("Last call", "What links the answers on the big screen?")) + linkBox(p);
    if (p.stage === "linkjudge") return wait("Links are in");
    return result(p.my_link_ok, p.my_link_ok ? p.my_link_value : p.link_wrong, p.my_link ? "" : "No link locked in");
  }
  if (r.type === "pounce") {
    if (p.stage === "open") {
      if (p.direct === me.id) return bar() + wait("This one’s yours", "Talk it over. You answer out loud when the pounce closes.");
      return bar() + (p.mine ? locked("Pounced with", p.mine) : field("pounce", `Pounce, or wait for the bounce from ${T(p.direct).name}`, "Pounce") + `<p class="quiet">Right ${signed(p.pr)}, wrong ${signed(p.pw)}. One try, no changes.</p>`);
    }
    if (p.stage === "bounce") return p.now === me.id ? bar() + wait("Your turn", "Answer out loud.") : wait(`${T(p.now).name} is answering`, p.mine ? "Your pounce is in." : p.passed.includes(me.id) ? "You’ve had your go." : "Be ready, it could bounce to you.");
    if (p.stage === "judge") return p.mine ? locked("Pounced with", p.mine) : wait("Checking the pounces");
    const x = p.pounces[0]; return x ? result(x.ok, x.ok ? p.pr : p.pw) : p.won === me.id ? result(true, p.pts) : wait("Next one coming");
  }
  if (r.type === "rapid") {
    const out = p.out.includes(me.id), first = p.buzzes[0] && p.buzzes[0].team === me.id;
    const word = p.stage === "ready" ? "Get ready" : p.stage === "revealed" ? (p.won === me.id ? `Right ${signed(p.gained)}` : out ? `Out ${signed(p.pw)}` : "Next one coming") : out ? "You’re out of this one" : p.stage === "buzzed" ? (first ? "Answer now" : `${T(p.buzzes[0].team).name} got there first`) : theme.words.buzz;
    return bar() + `<h1>${esc(word)}</h1><button id="buzz" class="${first ? "first" : ""}" aria-label="Buzz" ${p.stage === "running" && !out ? "" : "disabled"}>${theme.buzzer(first)}</button>`;
  }
  if (r.type === "shot") {
    const mine = p.turn === me.id;
    if (p.stage === "board") {
      if (!mine) return wait(`${T(p.turn).name} is choosing`, p.order.indexOf(me.id) > p.order.indexOf(p.turn) ? "Your turn is coming. Pick your topic." : "Watch the big screen.");
      return `<h1>Pick your question</h1><div class="cells">${p.topics.map(t => `<div><h3>${esc(t)}</h3><div class="row">${p.levels.map(l => { const c = p.cells.find(c => c.topic === t && c.points === l); return `<button data-t="${esc(t)}" data-p="${l}" class="${sel === t + l ? "sel" : ""}" ${c && !c.used ? "" : "disabled"} aria-label="${esc(t)} for ${l}">${l}</button>`; }).join("")}</div></div>`).join("")}</div>${sel ? `<button class="go" id="fire" style="position:sticky;bottom:12px">Lock it in</button>` : `<p class="quiet">Right wins the points. Wrong loses them.</p>`}`;
    }
    if (p.stage === "asking") return mine ? bar() + wait("Answer out loud", `${p.picked.topic} for ${p.picked.points}.`) : wait(`${T(p.turn).name} is answering`);
    return mine ? result(p.result === "right", p.result === "right" ? p.picked.points : -p.picked.points) : wait("Next team up soon");
  }
  if (p.stage === "wager") return bar() + (p.wager != null && editing !== dk("wager") ? locked("Your wager", p.wager, "wager") : `<h1>${esc(p.topic)}</h1>` + field("wager", `Your wager, 0 to ${p.max}`, "Set wager", "num") + `<div class="quick">${[0, .25, .5, 1].map(f => Math.round(p.max * f)).map(n => `<button type="button" data-w="${n}">${n}</button>`).join("")}</div>`);
  if (p.stage === "guess") return bar() + (p.guess != null && editing !== dk("guess") ? locked("Your guess", Number(p.guess).toLocaleString("en-IN"), "guess") : field("guess", "Your number", theme.words.guess, "num"));
  if (p.stage === "shots") return wait(theme.words.shots, theme.words.shotsub);
  return p.wager ? result(p.winners.includes(me.id), p.delta[me.id]) : wait("That’s the last one");
}
const place = n => ["", "1st", "2nd", "3rd"][n] || n + "th";

function draw(force) {
  const h = $("header"), me = S.me; h.hidden = false; h.style.setProperty("--c", me.color);
  h.innerHTML = `${pip(me)}<div class="n">${esc(me.name)}<small>${place(me.rank)} of ${S.teams.length}</small></div><div class="s">${num(me.score)}</div>`;
  cheer(S.phase === "final" && me.rank === 1);
  const html = body(); if (html === sig && !force) return tickBar();
  const a = document.activeElement, id = a && a.tagName === "INPUT" ? a.id : ""; sig = html; main.innerHTML = html;
  if (id && $("#" + id)) { const i = $("#" + id); i.focus(); i.setSelectionRange && i.setSelectionRange(i.value.length, i.value.length); }
  const b = $("#buzz"); if (b) b.addEventListener("pointerdown", e => { e.preventDefault(); if (!b.disabled) { b.disabled = true; move("buzz").then(ok => { if (!ok) sig = ""; }); } });
  tickBar();
}
main.addEventListener("input", e => { if (S && e.target.id) drafts[dk(e.target.id)] = e.target.value; });
main.addEventListener("submit", async e => {
  const f = e.target.dataset.f; if (!f) return; e.preventDefault();
  const v = $("input", e.target).value.trim(), btn = $(".go", e.target); if (!v) return say(f === "answer" ? "Type an answer first" : "Fill this in first");
  btn.disabled = true; const ok = await move(f, ["wager", "guess"].includes(f) ? { n: v } : { text: v }); btn.disabled = false;
  if (ok) { editing = ""; linking = false; document.activeElement && document.activeElement.blur(); draw(true); }
});
main.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b || !S) return;
  if (b.dataset.edit) { const k = b.dataset.edit, p = S.play; editing = dk(k); drafts[dk(k)] = String({ answer: p.mine, wager: p.wager, guess: p.guess }[k]); draw(true); $("#" + k).focus(); }
  else if (b.id === "openlink") { linking = true; draw(true); $("#link").focus(); }
  else if (b.dataset.t) { sel = b.dataset.t + b.dataset.p; sel_ = [b.dataset.t, +b.dataset.p]; draw(true); }
  else if (b.id === "fire") { b.disabled = true; move("pick", { topic: sel_[0], points: sel_[1] }).then(() => sel = null); }
  else if (b.dataset.w) { $("#wager").value = b.dataset.w; drafts[dk("wager")] = b.dataset.w; }
});
let sel_ = null;
function tickBar() {
  const l = left(S), i = $(".time i"); if (i && l != null) i.style.transform = `scaleX(${l / S.timer.len})`;
  if (l === 0 && S.phase === "play") {              // time's up: send whatever is typed (never a pounce or link)
    const p = S.play, k = { "theme.open": "answer", "last.wager": "wager", "last.guess": "guess" }[S.round.type + "." + p.stage]; if (!k) return;
    const d = (drafts[dk(k)] || "").trim(), cur = { answer: p.mine, wager: p.wager, guess: p.guess }[k];
    if (d && sent !== dk(k) && d !== String(cur ?? "") && $("#" + k)) { sent = dk(k); editing = ""; move(k, k === "answer" ? { text: d } : { n: d }); }
  }
}
setInterval(() => S && tickBar(), 100);
function start() {
  connect({ role: "team", key, onState: s => { S = s; look(s); draw(); }, onLink: ok => $("#off").hidden = ok, onDenied: () => { store.set("quiz.team", null); key = null; joinForm("Join to get back in"); } });
}
key ? start() : joinForm(); keepAwake(); addEventListener("pointerdown", keepAwake, { once: true });
