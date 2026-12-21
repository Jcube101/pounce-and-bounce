"""python3 -m pytest tests   (plays a whole quiz over HTTP with six teams)"""
import base64, io, json, sys, threading, time, urllib.error, urllib.request, zipfile
from pathlib import Path
import pytest
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import server


class C:
    def __init__(self, port): self.u = "http://127.0.0.1:%d" % port
    def up(self, files, slug="", key=None):
        return self.req("/admin/api/upload", {"slug": slug, "files": [{"name": n, "b64": base64.b64encode(b).decode()} for n, b in files]}, key or self.hk)
    def req(self, path, body=None, key=""):
        r = urllib.request.Request(self.u + path, json.dumps(body).encode() if body is not None else None, {"X-Key": key, "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(r, timeout=30) as x:
                raw = x.read(); return x.status, json.loads(raw) if raw[:1] == b"{" else raw
        except urllib.error.HTTPError as e: return e.code, json.loads(e.read())
    def see(self, role, key): return self.req("/api/poll?role=%s&v=0" % role, key=key)[1]
    def h(self, a, ok=True, **p):
        c, d = self.req("/api/host", dict(p, a=a), self.hk); assert (c == 200) == ok, (a, d); return d
    def t(self, i, kind, ok=True, **p):
        c, d = self.req("/api/team", dict(p, kind=kind), self.tk[i]); assert (c == 200) == ok, (i, kind, d); return d


@pytest.fixture
def g(tmp_path, monkeypatch):
    monkeypatch.setattr(server, "GRACE", 0.2)
    srv, lib = server.make_server("127.0.0.1", 0, "4321", tmp_path / "data")
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    c = C(srv.server_port); c.lib = lib; c.game = game = lib.game; c.tmp = tmp_path
    c.hk = c.req("/api/pin", {"pin": "4321"})[1]["key"]
    c.tk = [c.req("/api/join", {"name": "Team %d" % i})[1]["key"] for i in range(6)]
    c.ids = [t["id"] for t in game.s["teams"]]
    yield c
    srv.shutdown(); srv.server_close()


def sc(g): return [g.game.score(i) for i in g.ids]


def test_full_game(g):
    qs = g.game.data["rounds"]
    g.h("next"); g.h("next")
    # Round 1: hidden theme
    g.t(0, "link", ok=False, text="planets")
    for n in range(5):
        g.t(0, "answer", text=qs[0]["questions"][n]["answer"]); g.t(1, "answer", text="nonsense")
        for k, role in ((g.tk[0], "team"), (g.hk, "screen")):
            assert "answer" not in g.see(role, k)["play"]
        assert "q" not in g.see("team", g.tk[0])["play"]
        g.h("close"); g.h("next")
        if n == 1: g.t(0, "link", text="the planets"); g.t(0, "link", ok=False, text="again")
        if n == 2: g.t(1, "link", text="cheese"); assert g.game.g["links"][g.ids[1]]["value"] == 20
        g.h("next")
    g.t(2, "link", text="planet")
    g.h("close"); g.h("next")
    assert sc(g) == [80, -10, 10, 0, 0, 0]
    g.h("next"); assert g.game.g["phase"] == "scores"
    # Round 2: pounce and bounce
    g.h("next"); g.h("next")
    g.t(0, "pounce", ok=False, text="x"); g.t(1, "pounce", text="a koala"); g.t(2, "pounce", text="nope")
    v = g.see("team", g.tk[3])["play"]; assert v["pounced"] == [] and "pounces" not in v or v["pounces"] == []
    g.h("close"); assert g.game.bounce_team() == g.ids[0]
    g.h("wrong"); assert g.game.bounce_team() == g.ids[3]      # skips the two who pounced
    g.h("right"); g.h("next")
    assert sc(g) == [80, 0, 5, 10, 0, 0]
    g.h("next"); assert g.game.sub["direct"] == g.ids[1]
    g.h("close")
    for _ in range(6): g.h("wrong")
    assert g.game.sub["stage"] == "revealed" and g.game.sub["won"] is None
    g.h("next")
    for _ in range(4): g.h("close"); [g.h("wrong") for _ in range(6)]; g.h("next")
    # Round 3: buzzer
    g.h("next"); g.h("next"); g.t(0, "buzz", ok=False); g.h("go")
    assert "image" not in g.see("team", g.tk[0])["play"]
    g.t(4, "buzz"); g.t(5, "buzz"); g.h("wrong"); g.t(4, "buzz", ok=False); g.t(5, "buzz"); g.h("right")
    assert sc(g)[4:] == [-5, 20]
    g.h("next"); g.h("go"); g.h("reveal"); g.h("next"); g.h("go")
    for i in range(6): g.t(i, "buzz"); g.h("wrong")
    assert g.game.sub["stage"] == "revealed"
    g.h("undo"); assert sc(g)[5] == 20                            # last wrong taken back
    g.h("reveal"); g.h("next")
    # Round 4: lowest picks first
    g.h("next"); before = sc(g); g.h("next")
    order = g.game.sub["order"]; assert g.game.score(order[0]) == min(before)
    for n, q in enumerate(qs[3]["questions"][:6]):
        i = g.ids.index(order[n]); other = (i + 1) % 6
        g.t(other, "pick", ok=False, topic=q["topic"], points=q["points"])
        g.t(i, "pick", topic=q["topic"], points=q["points"]); b = sc(g)[i]
        assert "q" not in g.see("team", g.tk[i])["play"]
        g.h("right" if n % 2 else "wrong"); assert sc(g)[i] == b + (q["points"] if n % 2 else -q["points"])
        g.h("next")
    assert g.game.g["phase"] == "scores"
    # Round 5: closest wins
    g.h("next"); g.h("next"); b = sc(g)
    assert "q" not in g.see("screen", g.hk)["play"]              # wager before the question
    g.t(0, "wager", n=99999); assert g.game.sub["wagers"][g.ids[0]] == max(50, b[0])
    g.t(1, "wager", n=-4); assert g.game.sub["wagers"][g.ids[1]] == 0
    g.t(1, "wager", n=40); g.t(2, "wager", n=50); g.t(2, "wager", ok=False, n="nan")
    g.h("close"); g.t(0, "guess", n="2,00"); g.t(1, "guess", n=150); g.h("close")
    v = g.see("screen", g.hk)["play"]; assert v["shots"] == [] and "answer" not in v
    g.h("next"); v = g.see("screen", g.hk)["play"]; assert [x["guess"] for x in v["shots"]] == [150]
    g.h("next"); g.h("next")
    a = sc(g); assert a[0] == b[0] + max(50, b[0]) and a[1] == b[1] - 40 and a[2] == b[2] - 50 and a[3] == b[3]
    g.h("next"); assert g.game.g["phase"] == "final"
    # Restart: a crash keeps everything
    again = server.Library(g.tmp / "data").game
    assert again.g["phase"] == "final" and [again.score(i) for i in g.ids] == a
    # Reset
    g.h("reset", keep_teams=True); assert sc(g) == [0] * 6 and g.game.g["phase"] == "lobby"
    g.h("reset"); assert g.game.s["teams"] == [] and g.req("/api/poll?role=team&v=0", key=g.tk[0])[0] == 401


def test_security_and_bad_input(g):
    assert g.req("/api/host", {"a": "next"}, g.tk[0])[0] == 401
    assert g.req("/api/poll?role=screen&v=0", key=g.tk[0])[0] == 401
    assert g.req("/api/poll?role=host&v=0")[0] == 401
    assert g.req("/media/01.svg")[0] == 403
    for p in ("/data/host_keys.json", "/static/../server.py", "/static/%2e%2e/examples/demo/quiz.json", "/quiz.json"): assert g.req(p)[0] == 404
    # A proxy login on /admin doesn't read %2F as a slash, so encoded paths must not reach the admin API.
    for p in ("/admin%2Fapi%2Flist", "/admin%2fapi%2fexport?slug=test-quiz", "/%61dmin/api/list"): assert g.req(p, key=g.hk)[0] == 404
    assert g.req("/static/common%2Ecss")[0] == 200
    assert g.req("/api/join", {"name": "TEAM 1"})[0] == 409
    code = g.game.s["teams"][1]["code"]
    assert g.req("/api/join", {"name": "team 1", "code": code})[1]["key"] == g.tk[1]
    for b in ({"kind": "answer"}, {"kind": None}, {"kind": "pick", "points": []}): assert g.req("/api/team", b, g.tk[0])[0] in (400, 409)
    for _ in range(10): g.req("/api/pin", {"pin": "0"})
    assert g.req("/api/pin", {"pin": "4321"})[0] == 409


def test_double_tap_and_timer(g):
    step = g.game.s["step"]
    g.h("next", step=step); g.h("next", ok=False, step=step)
    assert g.game.g["phase"] == "intro"
    g.h("next"); g.game.data["rounds"][0]["seconds"] = 0.3; g.h("timer")
    time.sleep(1.2); assert g.game.sub["stage"] == "judge"; g.t(0, "answer", ok=False, text="late")
    g.h("undo"); assert g.game.sub["stage"] == "open"; g.t(0, "answer", text="mercury")


def test_buzz_race(g):
    g.h("goto", r=2); g.h("next"); g.h("go"); res = []
    ts = [threading.Thread(target=lambda i=i: res.append(g.req("/api/team", {"kind": "buzz"}, g.tk[i])[0])) for i in range(6)]
    [t.start() for t in ts]; [t.join() for t in ts]
    assert res == [200] * 6 and len({b["team"] for b in g.game.sub["buzzes"]}) == 6 and g.game.sub["buzzes"][0]["ms"] == 0


def test_push_is_quick(g):
    v = g.see("team", g.tk[0])["v"]; got = []
    t = threading.Thread(target=lambda: (g.req("/api/poll?role=team&v=%d" % v, key=g.tk[0]), got.append(time.time()))); t.start()
    time.sleep(0.4); s = time.time(); g.h("next"); t.join(5); assert got[0] - s < 0.3


DEMO = (ROOT / "examples/demo/quiz.json").read_bytes()
def small(title="Friends Night", **kw):
    return json.dumps(dict({"title": title, "rounds": [{"type": "last", "title": "One", "questions": [{"q": "How many?", "answer": 5}]}]}, **kw)).encode()


def test_library(g):
    g.h("next")                                                   # test quiz is mid-game
    c, d = g.up([("whatever.json", small())]); assert c == 200 and d["slug"] == "friends-night"
    assert g.up([("q.json", small())])[1]["slug"] == "friends-night-2"      # same title never overwrites
    waiting = []
    t = threading.Thread(target=lambda: waiting.append(g.req("/api/poll?role=team&v=%d" % g.game.s["v"], key=g.tk[0])[0])); t.start(); time.sleep(.3)
    g.h("switch", slug="friends-night"); t.join(3); assert waiting == [401]     # phones are told at once
    v = g.see("host", g.hk); assert v["title"] == "Friends Night" and v["teams"] == [] and v["phase"] == "lobby"
    g.h("switch", slug="test-quiz"); v = g.see("host", g.hk)
    assert v["phase"] == "intro" and len(v["teams"]) == 6 and g.req("/api/poll?role=team&v=0", key=g.tk[0])[0] == 200
    assert g.up([("q.json", DEMO)], "test-quiz")[0] == 409                  # never swap questions mid-game
    assert g.req("/admin/api/delete", {"slug": "test-quiz"}, g.hk)[0] == 409
    assert g.req("/admin/api/delete", {"slug": "friends-night-2"}, g.hk)[0] == 200
    c, z = g.req("/admin/api/export?slug=test-quiz", key=g.hk); names = zipfile.ZipFile(io.BytesIO(z)).namelist()
    assert "quiz.json" in names and "media/01.svg" in names and "state.json" not in names
    assert g.up([("backup.zip", z)])[1]["slug"] == "test-quiz-2"            # a download uploads straight back
    assert server.Library(g.tmp / "data").slug == "test-quiz"


def test_bad_uploads(g):
    before = g.lib.slugs()
    assert g.up([("q.json", small())], key="nope")[0] in (401, 413)
    assert g.req("/admin/api/list")[0] == 401 and g.req("/admin/api/export?slug=test-quiz")[0] == 401
    typo = b'{\n "title": "X",\n "rounds": [,]\n}'
    c, d = g.up([("q.json", typo)]); assert c == 409 and "line 3" in d["error"]
    c, d = g.up([("q.json", DEMO)]); assert c == 409 and "01.svg is missing" in d["error"]
    for b in (b"[]", b"null", b"{}", b"\xff\xfe", small(theme={"name": "nope"}), small(theme=[]), small(theme={"name": "classic", "colors": {"bg": "red;}"}}),
              json.dumps({"title": "X", "rounds": [{"type": "shot", "title": "a", "topics": [["x"]], "levels": [1], "questions": [{"q": "a", "answer": "b", "topic": ["x"], "points": 1}]}]}).encode()):
        c, d = g.up([("q.json", b)]); assert c == 409 and "Nothing was saved" in d["error"], b
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z: z.writestr("../../evil.svg", "<svg/>"); z.writestr("../quiz.json", small("Zip Slip")); z.writestr("run.py", "x"); z.writestr("__MACOSX/._quiz.json", "x")
    c, d = g.up([("a.zip", buf.getvalue())]); assert c == 200
    f = g.lib.quizzes / d["slug"]; assert sorted(x.name for x in f.rglob("*")) == ["evil.svg", "media", "quiz.json"]
    assert g.up([("a.zip", b"not a zip")])[0] == 409 and g.up([])[0] == 409
    assert g.req("/admin/api/upload", {"files": [{"name": "q.json", "b64": "!!"}]}, g.hk)[0] == 400
    g.h("switch", ok=False, slug="../../etc"); assert g.lib.slugs() == sorted(before + [d["slug"]])
    assert not [x for x in g.lib.quizzes.iterdir() if x.name.startswith(".")]


def test_update_keeps_pictures_and_teams(g):
    q = json.loads(DEMO); q["title"] = "Renamed"
    assert g.up([("q.json", json.dumps(q).encode())], "test-quiz")[0] == 200
    v = g.see("host", g.hk); assert v["title"] == "Renamed" and len(v["teams"]) == 6
