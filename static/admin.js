"use strict";
let key = store.get("quiz.host"), arm = "", armT;
const say = (m, bad) => { const e = $("#say"); e.textContent = m; e.className = bad ? "bad" : ""; e.hidden = false; e.scrollIntoView({ block: "nearest" }); };
async function load() {
  const r = await fetch("/admin/api/list", { headers: { "X-Key": key || "" }, cache: "no-store" }).catch(() => null);
  if (!r) return say("No connection. Try again", true);
  if (r.status === 401) { $("#app").hidden = true; $("#pin").hidden = false; return; }
  const { quizzes } = await r.json(); $("#pin").hidden = true; $("#app").hidden = false;
  $("#list").innerHTML = quizzes.map(q => `<div class="quiz"><div><b>${esc(q.title)}</b>${q.live ? '<span class="tag">Live</span>' : ""}<p class="${q.problem ? "bad-note" : ""}">${q.problem ? esc(q.problem) : `${q.rounds} rounds, ${q.questions} questions, ${esc(q.theme)} theme`}</p></div><div class="acts">${q.live ? "" : `<button data-do="live" data-s="${esc(q.slug)}">Make live</button>`}<label class="pick">Update files<input type="file" multiple data-up="${esc(q.slug)}" accept=".json,.zip,.png,.jpg,.jpeg,.webp,.gif,.svg"></label><button data-do="save" data-s="${esc(q.slug)}">Download</button>${q.live ? "" : `<button class="warn" data-do="del" data-s="${esc(q.slug)}">${arm === q.slug ? "Tap again to delete" : "Delete"}</button>`}</div></div>`).join("");
}
const b64 = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(",") + 1)); r.onerror = no; r.readAsDataURL(f); });
document.addEventListener("change", async e => {
  const i = e.target; if (i.type !== "file" || !i.files.length) return;
  const list = [...i.files], slug = i.dataset.up || "";
  if (list.reduce((n, f) => n + f.size, 0) > 60 * 1024 * 1024) { i.value = ""; return say("Those files add up to more than 60 MB. Use smaller pictures", true); }
  say("Uploading");
  try {
    const files = await Promise.all(list.map(async f => ({ name: f.name, b64: await b64(f) })));
    const d = await post("/admin/api/upload", { files, slug }, key); say(slug ? `${d.title} updated` : `${d.title} added. Make it live when you\u2019re ready`); await load();
  } catch (x) { say(x.message, true); }
  i.value = "";
});
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-do]"); if (!b) return; const s = b.dataset.s;
  try {
    if (b.dataset.do === "live") { await post("/api/host", { a: "switch", slug: s }, key); say("Now live"); }
    if (b.dataset.do === "del") {
      if (arm !== s) { arm = s; clearTimeout(armT); armT = setTimeout(() => { arm = ""; load(); }, 4000); return load(); }
      arm = ""; clearTimeout(armT); await post("/admin/api/delete", { slug: s }, key); say("Deleted");
    }
    if (b.dataset.do === "save") {
      const r = await fetch("/admin/api/export?slug=" + encodeURIComponent(s), { headers: { "X-Key": key } }); if (!r.ok) throw new Error("Download failed. Try again");
      const a = document.createElement("a"); a.href = URL.createObjectURL(await r.blob()); a.download = s + ".zip"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); return;
    }
    await load();
  } catch (x) { say(x.message, true); }
});
$("#pin").onsubmit = async e => { e.preventDefault(); try { key = (await post("/api/pin", { pin: $("#pin input").value.trim() })).key; store.set("quiz.host", key); $("#say").hidden = true; load(); } catch (x) { say(x.message, true); } };
load();
