#!/usr/bin/env python3
"""Pounce and Bounce: live team quizzes. Standard library only, so it runs on any Python 3.9+.

  python3 server.py                 loopback only (behind Cloudflare Tunnel)
  python3 server.py --lan           reachable by phones on the same Wi-Fi/hotspot
"""
import argparse, base64, binascii, copy, difflib, io, json, math, os, re, secrets, shutil, socket, sys, threading, time, unicodedata, zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from qr import qr_svg

ROOT = Path(__file__).resolve().parent
COLORS = ["#FF4B3E", "#FFD400", "#1FBF75", "#FF8FD0", "#FF9A1F", "#8FE3FF", "#B79CFF", "#C6F04A"]
GRACE = 2.0        # seconds after a timer in which a phone's auto-submit still counts
MAX_TEAMS = 8
MAX_UPLOAD = 60 * 1024 * 1024
IMAGES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml"}
TYPES = dict(IMAGES, **{".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff": "font/woff", ".txt": "text/plain; charset=utf-8"})
THEMES = ("classic", "target")


class Bad(Exception):
    """A request the game refuses, with a message fit to show a player."""


def norm(s):
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9 ]+", " ", s)
    return " ".join(w for w in s.split() if w not in ("the", "a", "an"))


def looks_right(given, accept):
    g = norm(given)
    if not g:
        return False
    for a in accept:
        a = norm(a)
        if g == a or (len(a) > 3 and difflib.SequenceMatcher(None, g, a).ratio() >= 0.84):
            return True
        if len(a) > 3 and re.search(r"\b%s\b" % re.escape(a), g):
            return True
    return False


def load_quiz(folder):
    """Read and check a quiz folder. Raises ValueError naming every problem found."""
    try:
        return check_quiz(folder)
    except (TypeError, AttributeError, KeyError):
        raise ValueError("The questions file isn't laid out like a quiz. Compare it with the example")


def check_quiz(folder):
    folder = Path(folder)
    try:
        data = json.loads((folder / "quiz.json").read_text(encoding="utf-8-sig"))
    except json.JSONDecodeError as e:
        raise ValueError("The questions file has a typo on line %d: %s" % (e.lineno, e.msg))
    except (OSError, UnicodeDecodeError):
        raise ValueError("No readable questions file found")
    if not isinstance(data, dict) or not isinstance(data.get("rounds"), list) or not data["rounds"]:
        raise ValueError("The questions file needs a list of rounds")
    bad = []
    if not str(data.get("title", "")).strip():
        bad.append("The quiz needs a title")
    theme = data.setdefault("theme", {})
    if not isinstance(theme, dict) or theme.setdefault("name", "classic") not in THEMES:
        bad.append("Theme must be one of: " + ", ".join(THEMES))
    elif any(not re.fullmatch(r"#[0-9a-fA-F]{6}", str(c)) for c in theme.get("colors", {}).values()):
        bad.append("Theme colours must look like #1b3be0")
    for i, r in enumerate(data["rounds"], 1):
        if not isinstance(r, dict) or r.get("type") not in ("theme", "pounce", "rapid", "shot", "last"):
            bad.append("Round %d has an unknown type" % i)
            continue
        t, qs = r["type"], r.get("questions")
        if not r.get("title"):
            bad.append("Round %d has no title" % i)
        if not isinstance(qs, list) or not qs or not all(isinstance(q, dict) for q in qs):
            bad.append("Round %d has no questions" % i)
            continue
        if t == "last" and len(qs) != 1:
            bad.append("Round %d: a last round has exactly one question" % i)
        if t == "shot" and not (isinstance(r.get("topics"), list) and isinstance(r.get("levels"), list)):
            bad.append("Round %d needs topics and levels" % i)
            continue
        cells = set()
        for j, q in enumerate(qs, 1):
            where = "Round %d, question %d" % (i, j)
            if q.get("answer") in (None, ""):
                bad.append(where + " has no answer")
            if not isinstance(q.get("accept", []), list):
                bad.append(where + ": accept must be a list")
            if t == "rapid":
                name = str(q.get("image", ""))
                if Path(name).name != name or not (folder / "media" / name).is_file():
                    bad.append(where + ": picture %s is missing" % (name or "name"))
            elif not q.get("q"):
                bad.append(where + " has no question text")
            if t == "last" and (isinstance(q.get("answer"), bool) or not isinstance(q.get("answer"), (int, float))):
                bad.append(where + ": answer must be a number, with no quotes or commas")
            if t == "shot":
                cell = (q.get("topic"), q.get("points"))
                if cell[0] not in r["topics"] or cell[1] not in r["levels"]:
                    bad.append(where + ": topic or points not on the board")
                elif cell in cells:
                    bad.append(where + ": %s for %s is used twice" % cell)
                cells.add(cell)
    if bad:
        raise ValueError(". ".join(bad[:12]))
    return data


class Game:
    def __init__(self, folder, cv=None):
        self.cv = cv or threading.Condition(threading.RLock())
        self.folder = Path(folder)
        self.state_path = self.folder / "state.json"
        self.data = load_quiz(folder)
        self.seen = {}
        self.history = []
        self.s = self.blank()
        if self.state_path.exists():
            try:
                self.s = json.loads(self.state_path.read_text())
                self.s["v"] = max(self.s["v"] + 1, int(time.time() * 1000))
            except ValueError:
                os.replace(self.state_path, self.state_path.with_suffix(".broken"))

    # ---------- state ----------
    def blank(self):
        return {"v": int(time.time() * 1000), "step": 1, "teams": [],
                "g": {"phase": "lobby", "r": 0, "q": 0, "sub": {}, "log": [], "used": []}, "board": False}

    def commit(self):
        self.s["v"] += 1
        tmp = self.state_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.s))
        os.replace(tmp, self.state_path)
        self.cv.notify_all()

    @property
    def g(self):
        return self.s["g"]

    @property
    def sub(self):
        return self.g["sub"]

    @property
    def rnd(self):
        return self.data["rounds"][self.g["r"]]

    @property
    def qn(self):
        qs = self.rnd["questions"]
        return qs[self.g["q"]] if self.g["q"] < len(qs) else None

    def team(self, tid):
        for t in self.s["teams"]:
            if t["id"] == tid:
                return t
        raise Bad("That team is no longer in the game")

    def score(self, tid):
        return sum(e["pts"] for e in self.g["log"] if e["team"] == tid)

    def standings(self):
        """Every team in join order, each with its score and rank. Screens sort only where ranking matters."""
        rows = [{"id": t["id"], "name": t["name"], "color": t["color"], "score": self.score(t["id"])} for t in self.s["teams"]]
        ladder = sorted((r["score"] for r in rows), reverse=True)
        for r in rows:
            r["rank"] = ladder.index(r["score"]) + 1
        return rows

    def award(self, tid, pts, why):
        if pts:
            self.g["log"].append({"team": tid, "pts": int(pts), "why": why, "r": self.g["r"], "q": self.g["q"]})

    def start_timer(self, secs):
        self.sub["ends"] = time.time() + secs
        self.sub["len"] = secs

    def stop_timer(self):
        self.sub.pop("ends", None)
        self.sub.pop("len", None)

    def is_open(self):
        e = self.sub.get("ends")
        return e is None or time.time() <= e + GRACE

    # ---------- joining ----------
    def join(self, name, code):
        name = " ".join(str(name).split())[:22]
        if not name:
            raise Bad("Give your team a name")
        for t in self.s["teams"]:
            if t["name"].lower() == name.lower():
                if str(code or "").strip() != t["code"]:
                    raise Bad("That name is taken. If it's your team, enter its 4-digit team code")
                return t
        if len(self.s["teams"]) >= MAX_TEAMS:
            raise Bad("The quiz is full. Ask the host")
        used = {t["color"] for t in self.s["teams"]}
        t = {"id": secrets.token_hex(3), "name": name, "key": secrets.token_urlsafe(18),
             "code": "%04d" % secrets.randbelow(10000), "color": next(c for c in COLORS if c not in used)}
        self.s["teams"].append(t)
        self.commit()
        return t

    # ---------- team moves ----------
    def team_move(self, tid, kind, p):
        g, s = self.g, self.sub
        self.team(tid)
        if p.get("step") is not None and p["step"] != self.s["step"] and kind not in ("link", "buzz"):
            raise Bad("Too late, that one has moved on")
        typ = self.rnd["type"] if g["phase"] == "play" else None
        text = " ".join(str(p.get("text", "")).split())[:120]
        if kind == "answer" and typ == "theme" and s["stage"] == "open":
            if not self.is_open():
                raise Bad("Time's up")
            if not text:
                raise Bad("Type an answer first")
            s["answers"][tid] = text
        elif kind == "link" and typ == "theme":
            if not self.link_open():
                raise Bad("The link isn't open right now")
            if tid in g["links"]:
                raise Bad("You've already locked in your link")
            if not text:
                raise Bad("Type the link first")
            g["links"][tid] = {"text": text, "value": self.link_value()}
        elif kind == "pounce" and typ == "pounce" and s["stage"] == "open":
            if tid == s["direct"]:
                raise Bad("This one is your direct question")
            if not self.is_open():
                raise Bad("The pounce is closed")
            if tid in s["pounces"]:
                raise Bad("Your pounce is already in")
            if not text:
                raise Bad("Type your answer to pounce")
            s["pounces"][tid] = text
        elif kind == "buzz" and typ == "rapid":
            now = time.time()
            if s["stage"] == "buzzed" and tid not in s["out"] and tid not in [b["team"] for b in s["buzzes"]]:
                s["buzzes"].append({"team": tid, "ms": int((now - s["buzz_at"]) * 1000)})
            elif s["stage"] == "running":
                if tid in s["out"]:
                    raise Bad("You're out of this one")
                s["elapsed"] += now - s["since"]
                s.update(stage="buzzed", buzz_at=now, buzzes=[{"team": tid, "ms": 0}])
                self.start_timer(self.rnd.get("answer_seconds", 10))
                self.s["step"] += 1
            else:
                raise Bad("Not live yet")
        elif kind == "pick" and typ == "shot" and s["stage"] == "board":
            if tid != s["order"][g["q"]]:
                raise Bad("It's not your turn to pick")
            before = copy.deepcopy(g)
            self.pick(p.get("topic"), p.get("points"))
            self.history = (self.history + [before])[-40:]
        elif kind == "wager" and typ == "last" and s["stage"] == "wager":
            if not self.is_open():
                raise Bad("Wagers are closed")
            s["wagers"][tid] = max(0, min(self.max_wager(tid), self.to_int(p.get("n"))))
        elif kind == "guess" and typ == "last" and s["stage"] == "guess":
            if not self.is_open():
                raise Bad("Time's up")
            n = self.to_num(p.get("n"))
            s["guesses"][tid] = n
        else:
            raise Bad("Too late, that one has closed")
        self.commit()

    @staticmethod
    def to_num(v):
        try:
            n = float(str(v).replace(",", "").strip())
            if not math.isfinite(n) or abs(n) > 1e15:
                raise ValueError
            return int(n) if n == int(n) else n
        except ValueError:
            raise Bad("Enter a number")

    def to_int(self, v):
        return int(self.to_num(v))

    def max_wager(self, tid):
        return max(int(self.rnd.get("min_cap", 50)), self.score(tid))

    # ---------- hidden link ----------
    def revealed(self):
        return self.g["q"] + (1 if self.sub.get("stage") in ("revealed", "link", "linkjudge", "linkdone") else 0)

    def link_value(self):
        table = self.rnd.get("link_points", {})
        n = self.revealed()
        keys = sorted(int(k) for k in table if int(k) <= n)
        return table[str(keys[-1])] if keys else 0

    def link_open(self):
        return self.sub.get("stage") in ("open", "judge", "revealed", "link") and self.link_value() > 0 and self.is_open_link()

    def is_open_link(self):
        return self.sub.get("stage") != "link" or self.is_open()

    # ---------- call your shot ----------
    def pick(self, topic, points):
        for i, q in enumerate(self.rnd["questions"]):
            if q["topic"] == topic and q["points"] == points and i not in self.g["used"]:
                self.g["used"].append(i)
                self.sub.update(stage="asking", pick=i)
                self.s["step"] += 1
                return
        raise Bad("That one isn't available")

    # ---------- flow ----------
    def enter_question(self):
        g, r = self.g, self.rnd
        t = r["type"]
        ids = [x["id"] for x in self.s["teams"]]
        if t == "theme":
            g["sub"] = {"stage": "open", "answers": {}, "marks": {}}
        elif t == "pounce":
            last = self.sub.get("direct")    # follow on from the last direct team, so a removal skips nobody
            direct = ids[(ids.index(last) + 1) % len(ids)] if last in ids else ids[g["q"] % len(ids)]
            g["sub"] = {"stage": "open", "direct": direct, "pounces": {}, "marks": {}, "passed": [], "won": None}
        elif t == "rapid":
            g["sub"] = {"stage": "ready", "elapsed": 0.0, "out": [], "buzzes": [], "won": None}
        elif t == "shot":
            lowest_first = reversed(sorted(self.standings(), key=lambda x: -x["score"]))
            order = self.sub.get("order") or [x["id"] for x in lowest_first]
            g["sub"] = {"stage": "board", "order": order, "pick": None, "result": None}
        elif t == "last":
            g["sub"] = {"stage": "wager", "wagers": {}, "guesses": {}, "shown": 0}

    def turns(self):
        """How many questions this round has. On the topic board, how many turns."""
        n = len(self.rnd["questions"])
        if self.rnd["type"] != "shot":
            return n
        # Every finished turn used a question, including turns of teams removed since.
        spent = len(self.g["used"]) - (self.sub.get("stage") in ("asking", "revealed"))
        return min(len(self.sub.get("order", [])), self.g["q"] + n - spent)

    def end_round(self):
        self.g["phase"] = "final" if self.g["r"] + 1 >= len(self.data["rounds"]) else "scores"
        self.g["sub"] = {}

    def next_question(self):
        if self.g["q"] + 1 < self.turns():
            self.g["q"] += 1
            self.enter_question()
        else:
            self.end_round()

    def last_question(self):
        return self.g["q"] + 1 >= self.turns()

    # ---------- removing a team ----------
    def remove(self, tid):
        """Take a team out in any phase: its points go, its key stops working and the live question is tidied."""
        self.team(tid)
        g = self.g
        before = [t["id"] for t in self.s["teams"]]
        live = g["phase"] == "play"
        answering = live and self.rnd["type"] == "pounce" and self.sub["stage"] == "bounce" and self.bounce_team() == tid
        shot_shown = (live and self.rnd["type"] == "last" and self.sub["stage"] == "shots"
                      and tid in [x["team"] for x in self.shots()[:self.sub["shown"]]])
        self.s["teams"] = [t for t in self.s["teams"] if t["id"] != tid]
        g["log"] = [e for e in g["log"] if e["team"] != tid]
        g.get("links", {}).pop(tid, None)
        self.seen.pop(tid, None)
        self.history = []                      # undo must not bring the team back
        if not self.s["teams"]:
            g.update(phase="lobby", r=0, q=0, sub={}, used=[], links={})
            self.s["board"] = False
        elif live:
            s, typ, st = self.sub, self.rnd["type"], self.sub["stage"]
            if typ == "theme":
                s["answers"].pop(tid, None)
                s["marks"].pop(tid, None)
            elif typ == "pounce":
                self.remove_pouncer(tid, before, answering)
            elif typ == "rapid":
                self.remove_buzzer(tid)
            elif typ == "shot" and tid in s["order"]:
                self.remove_picker(tid)
            elif typ == "last":
                s["wagers"].pop(tid, None)
                s["guesses"].pop(tid, None)
                s.get("delta", {}).pop(tid, None)
                if tid in s.get("winners", []):
                    s["winners"].remove(tid)
                if shot_shown:
                    s["shown"] -= 1

    def remove_pouncer(self, tid, before, answering):
        s, st = self.sub, self.sub["stage"]
        if s["direct"] == tid:
            # While the question is live it passes to the next team. Once the bounce is over, step
            # back instead, so that the next question still goes to the team after this one.
            step = 1 if st in ("open", "bounce") else -1
            s["direct"] = before[(before.index(tid) + step) % len(before)]
            if st == "open":
                s["pounces"].pop(s["direct"], None)      # it now answers out loud, not by pounce
        s["pounces"].pop(tid, None)
        s["marks"].pop(tid, None)
        if tid in s["passed"]:
            s["passed"].remove(tid)
        if s["won"] == tid:
            s["won"] = None
        if st == "bounce":
            if answering:
                self.stop_timer()
            if self.bounce_team() is None:
                self.end_bounce()
        elif st == "judge" and not s["pounces"]:
            self.settle_pounce()

    def remove_buzzer(self, tid):
        s, st = self.sub, self.sub["stage"]
        had_buzzer = st == "buzzed" and s["buzzes"][0]["team"] == tid
        s["buzzes"] = [b for b in s["buzzes"] if b["team"] != tid]
        if tid in s["out"]:
            s["out"].remove(tid)
        if s["won"] == tid:
            s["won"] = None
        if had_buzzer:
            self.stop_timer()
            if s["buzzes"]:
                lag = s["buzzes"][0]["ms"]
                for b in s["buzzes"]:
                    b["ms"] -= lag
                self.start_timer(self.rnd.get("answer_seconds", 10))
            else:
                s.update(stage="running", since=time.time())
        if s["stage"] == "running" and all(t["id"] in s["out"] for t in self.s["teams"]):
            s["stage"] = "revealed"

    def remove_picker(self, tid):
        g, s = self.g, self.sub
        k = s["order"].index(tid)
        s["order"].remove(tid)
        if k < g["q"]:
            g["q"] -= 1
        elif k == g["q"]:
            self.stop_timer()
            if s["stage"] == "asking":
                g["used"].remove(s["pick"])              # never answered, so it goes back on the board
            s.update(stage="board", pick=None, result=None)
            if g["q"] >= self.turns():
                self.end_round()

    def bounce_team(self):
        s = self.sub
        ids = [t["id"] for t in self.s["teams"]]
        if s["direct"] not in ids:
            return next((i for i in ids if i not in s["passed"] and i not in s["pounces"]), None)
        k = ids.index(s["direct"])
        for tid in ids[k:] + ids[:k]:
            if tid not in s["passed"] and tid not in s["pounces"]:
                return tid
        return None

    def suggest(self, texts, accept, marks):
        for tid, txt in texts.items():
            marks.setdefault(tid, looks_right(txt, accept))

    def shots(self):
        """Guesses as shots, furthest first. Ring position never reveals the answer itself."""
        a = self.qn["answer"]
        out = []
        for i, t in enumerate(self.s["teams"]):
            if t["id"] in self.sub["guesses"]:
                g = self.sub["guesses"][t["id"]]
                d = abs(g - a)
                r = min(1.0, math.sqrt(d / max(abs(a), 1)))
                out.append({"team": t["id"], "guess": g, "d": d, "r": round(r, 4),
                            "ring": round(10.9 * (1 - r), 1), "angle": round((i * 137.5 + 25) % 360, 1)})
        out.sort(key=lambda x: -x["d"])
        return out

    def host_move(self, a, p):
        g = self.g
        if a == "board":
            self.s["board"] = bool(p.get("on"))
            return self.commit()
        if a == "undo":
            if not self.history:
                raise Bad("Nothing to undo")
            self.s["g"] = self.history.pop()
            self.stop_timer()
            if self.sub.get("stage") == "running":
                self.sub["since"] = time.time()
            self.s["step"] += 1
            return self.commit()
        if a == "reset":
            keep, step, v = self.s["teams"], self.s["step"], self.s["v"]
            self.s = self.blank()
            self.s.update(step=step + 1, v=max(v, self.s["v"]))
            if p.get("keep_teams"):
                self.s["teams"] = keep
            self.history = []
            return self.commit()
        if a == "rename":
            name = " ".join(str(p.get("name", "")).split())[:22]
            if not name or any(t["name"].lower() == name.lower() and t["id"] != p.get("team") for t in self.s["teams"]):
                raise Bad("Choose a different name")
            self.team(p.get("team"))["name"] = name
            return self.commit()
        if a == "remove":
            self.remove(p.get("team"))
            self.s["step"] += 1                # taps made before the removal no longer apply
            return self.commit()

        if p.get("step") is not None and p["step"] != self.s["step"]:
            raise Bad("The game had already moved on, so nothing changed")
        before = copy.deepcopy(g)
        self.apply_host(a, p)
        self.history = (self.history + [before])[-40:]
        if a not in ("mark", "linkmark", "adjust", "addtime", "timer"):
            self.s["step"] += 1
        self.commit()

    def apply_host(self, a, p):
        g, s = self.g, self.sub
        ph = g["phase"]
        if a == "adjust":
            self.team(p.get("team"))
            pts = self.to_int(p.get("pts"))
            if abs(pts) > 500:
                raise Bad("Keep adjustments under 500")
            return self.award(p["team"], pts, "Host adjustment")
        if a == "goto":
            r = self.to_int(p.get("r"))
            if not self.s["teams"]:
                raise Bad("Wait for at least one team to join")
            if not 0 <= r < len(self.data["rounds"]):
                raise Bad("No such round")
            g.update(phase="intro", r=r, q=0, sub={}, used=[], links={})
            self.s["board"] = False
            return
        if a == "next" and ph == "lobby":
            if not self.s["teams"]:
                raise Bad("Wait for at least one team to join")
            g.update(phase="intro", r=0, q=0, sub={}, used=[], links={})
            return
        if a == "next" and ph == "intro":
            g.update(phase="play", q=0, sub={}, used=[], links={})
            return self.enter_question()
        if a == "next" and ph == "scores":
            g.update(phase="intro", r=g["r"] + 1, q=0, sub={}, used=[], links={})
            return
        if ph != "play":
            raise Bad("That doesn't apply right now")

        r, q, typ, st = self.rnd, self.qn, self.rnd["type"], s["stage"]
        names = {t["id"]: t["name"] for t in self.s["teams"]}
        if a == "timer":
            if st == "bounce":
                return self.start_timer(r.get("bounce_seconds", 20))
            return self.start_timer(r.get("seconds", 30))
        if a == "addtime":
            if "ends" not in s:
                raise Bad("No timer is running")
            s["ends"] += 15
            s["len"] += 15
            return

        if typ == "theme":
            if a == "close" and st == "open":
                return self.close_theme()
            if a == "mark" and st == "judge":
                s["marks"][p["team"]] = bool(p["ok"])
                return
            if a == "linkmark" and st == "linkjudge":
                g["links"][p["team"]]["ok"] = bool(p["ok"])
                return
            if a == "next" and st == "judge":
                for tid, ok in s["marks"].items():
                    if ok and tid in names:
                        self.award(tid, r.get("right", 10), r["title"])
                s["stage"] = "revealed"
                return
            if a == "next" and st == "revealed":
                if self.last_question() and r.get("link"):
                    s["stage"] = "link"
                    return self.stop_timer()
                return self.next_question()
            if a == "close" and st == "link":
                return self.close_link()
            if a == "next" and st == "linkjudge":
                for tid, l in g["links"].items():
                    if tid in names:
                        self.award(tid, l["value"] if l.get("ok") else r.get("link_wrong", -10), "Hidden link")
                s["stage"] = "linkdone"
                return
            if a == "next" and st == "linkdone":
                return self.next_question()

        if typ == "pounce":
            if a == "close" and st == "open":
                return self.close_pounce()
            if a in ("right", "wrong") and st == "bounce":
                tid = self.bounce_team()
                self.stop_timer()
                if a == "right":
                    s["won"] = tid
                else:
                    s["passed"].append(tid)
                if a == "right" or self.bounce_team() is None:
                    self.end_bounce()
                return
            if a == "mark" and st == "judge":
                s["marks"][p["team"]] = bool(p["ok"])
                return
            if a == "next" and st == "judge":
                return self.settle_pounce()
            if a == "next" and st == "revealed":
                return self.next_question()

        if typ == "rapid":
            if a == "go" and st == "ready":
                s.update(stage="running", since=time.time())
                return
            if a in ("right", "wrong") and st == "buzzed":
                tid = s["buzzes"][0]["team"]
                self.stop_timer()
                if a == "right":
                    self.award(tid, self.rapid_value(), r["title"])
                    s.update(won=tid, stage="revealed", gained=self.rapid_value())
                else:
                    self.award(tid, r.get("wrong", -5), r["title"])
                    s["out"].append(tid)
                    s["buzzes"] = []
                    if all(i in s["out"] for i in names):
                        s["stage"] = "revealed"
                    else:
                        s.update(stage="running", since=time.time())
                return
            if a == "reveal" and st in ("running", "buzzed"):
                self.stop_timer()
                s["stage"] = "revealed"
                return
            if a == "next" and st == "revealed":
                return self.next_question()

        if typ == "shot":
            if a == "pick" and st == "board":
                self.pick(p.get("topic"), p.get("points"))
                self.s["step"] -= 1  # host_move adds the step
                return
            if a in ("right", "wrong") and st == "asking":
                self.stop_timer()
                pts = r["questions"][s["pick"]]["points"]
                tid = s["order"][g["q"]]
                self.award(tid, pts if a == "right" else -pts, r["title"])
                s.update(stage="revealed", result=a)
                return
            if a == "next" and st == "revealed":
                return self.next_question()

        if typ == "last":
            if a == "close" and st == "wager":
                self.stop_timer()
                s["stage"] = "guess"
                return
            if a == "close" and st == "guess":
                self.stop_timer()
                s["stage"] = "shots"
                return
            if a == "next" and st == "shots":
                if s["shown"] < len(self.shots()):
                    s["shown"] += 1
                    return
                return self.settle_last()
            if a == "next" and st == "revealed":
                return self.next_question()
        raise Bad("That doesn't apply right now")

    def close_theme(self):
        s = self.sub
        self.stop_timer()
        s["stage"] = "judge"
        self.suggest(s["answers"], self.accept(self.qn), s["marks"])

    def close_link(self):
        self.stop_timer()
        self.sub["stage"] = "linkjudge"
        for l in self.g["links"].values():
            l.setdefault("ok", looks_right(l["text"], self.rnd.get("link_accept", [self.rnd["link"]])))

    def close_pounce(self):
        s = self.sub
        self.stop_timer()
        s["stage"] = "bounce"
        self.suggest(s["pounces"], self.accept(self.qn), s["marks"])
        if self.bounce_team() is None:
            self.end_bounce()

    def end_bounce(self):
        if self.sub["pounces"]:
            self.sub["stage"] = "judge"
        else:
            self.settle_pounce()

    def settle_pounce(self):
        s, r = self.sub, self.rnd
        ids = [t["id"] for t in self.s["teams"]]
        for tid in s["pounces"]:
            if tid in ids:
                self.award(tid, r.get("pounce_right", 10) if s["marks"].get(tid) else r.get("pounce_wrong", -5), "Pounce")
        if s["won"]:
            self.award(s["won"], r.get("right", 10), "Bounce")
        s["stage"] = "revealed"

    def settle_last(self):
        s = self.sub
        shots = self.shots()
        best = min((x["d"] for x in shots), default=None)
        s["winners"] = [x["team"] for x in shots if x["d"] == best]
        s["delta"] = {}
        for t in self.s["teams"]:
            w = s["wagers"].get(t["id"], 0)
            s["delta"][t["id"]] = w if t["id"] in s["winners"] else -w
            self.award(t["id"], s["delta"][t["id"]], self.rnd["title"])
        s["stage"] = "revealed"

    @staticmethod
    def accept(q):
        return q.get("accept") or [str(q["answer"])]

    # rapid fire clock
    def rapid_elapsed(self):
        s = self.sub
        return s["elapsed"] + (time.time() - s["since"] if s["stage"] == "running" else 0)

    def rapid_value(self):
        vals, each = self.rnd.get("values", [20, 15, 10, 5]), self.rnd.get("step_seconds", 7)
        return vals[min(len(vals) - 1, int(self.rapid_elapsed() // each))]

    def tick(self):
        """Close anything whose timer (plus grace) has run out."""
        with self.cv:
            s = self.sub
            if self.g["phase"] != "play" or "ends" not in s or time.time() <= s["ends"] + GRACE:
                return
            t, st = self.rnd["type"], s["stage"]
            before = copy.deepcopy(self.g)
            if (t, st) == ("theme", "open"):
                self.close_theme()
            elif (t, st) == ("theme", "link"):
                self.close_link()
            elif (t, st) == ("pounce", "open"):
                self.close_pounce()
            elif (t, st) == ("last", "wager"):
                self.stop_timer()
                s["stage"] = "guess"
            elif (t, st) == ("last", "guess"):
                self.stop_timer()
                s["stage"] = "shots"
            else:
                return  # spoken-answer timers are advisory; the host decides
            self.history = (self.history + [before])[-40:]
            self.s["step"] += 1
            self.commit()

    # ---------- views ----------
    def view(self, role, tid=None):
        g, s = self.g, self.sub
        v = {"v": self.s["v"], "step": self.s["step"], "phase": g["phase"], "title": self.data["title"], "tagline": self.data.get("tagline", ""), "theme": self.data["theme"],
             "teams": self.standings(), "rounds": len(self.data["rounds"]), "board": self.s["board"]}
        if g["phase"] != "lobby":
            r = self.rnd
            v["round"] = {"n": g["r"] + 1, "title": r["title"], "type": r["type"], "blurb": r.get("blurb", ""), "rules": r.get("rules", [])}
        if "ends" in s:
            v["timer"] = {"left": s["ends"] - time.time(), "len": s["len"]}
        if g["phase"] == "play":
            v["play"] = self.play_view(role, tid)
        if role == "team":
            t = self.team(tid)
            v["me"] = dict(next(x for x in v["teams"] if x["id"] == tid), code=t["code"])
            v["play"] = v.get("play")
        if role == "host":
            now = time.time()
            for row in v["teams"]:
                row["code"] = self.team(row["id"])["code"]
                row["here"] = now - self.seen.get(row["id"], 0) < 30
            v["roundlist"] = [x["title"] for x in self.data["rounds"]]
            v["warnings"] = self.warnings()
            v["can_undo"] = bool(self.history)
            v["log"] = g["log"][-12:][::-1]
        return v

    def warnings(self):
        out, n = [], len(self.s["teams"])
        for r in self.data["rounds"]:
            k = len(r["questions"])
            if r["type"] in ("pounce", "shot") and k < n:
                out.append("%s has %d questions for %d teams, so %d won't get a turn." % (r["title"], k, n, n - k))
        s = sum(str(q.get("q", "")).startswith("SAMPLE") or str(q.get("note", "")).startswith("SAMPLE") for r in self.data["rounds"] for q in r["questions"])
        if s:
            out.append("%d questions are still samples." % s)
        return out

    def play_view(self, role, tid):
        g, s, r = self.g, self.sub, self.rnd
        t, st, host, team = r["type"], s["stage"], role == "host", role == "team"
        q = r["questions"][s["pick"]] if t == "shot" and s["pick"] is not None else (None if t == "shot" else self.qn)
        p = {"stage": st, "n": g["q"] + 1, "of": self.turns()}
        joined = lambda d: [(x["id"], d[x["id"]]) for x in self.s["teams"] if x["id"] in d]   # join order, not arrival
        shown = st in ("revealed", "link", "linkjudge", "linkdone")
        # Question text goes to the projector and host only: nothing to copy on a team phone.
        if q and not team:
            if t == "last" and st == "wager":
                p["topic"] = q.get("topic", "")
            elif t != "rapid":
                p["q"] = q["q"]
            if host or shown:
                p["answer"] = ("{:,}".format(q["answer"]) if t == "last" else q["answer"])
                p["note"] = q.get("note", "")
            if host:
                p["accept"] = q.get("accept", [])

        p["pts"] = r.get("right", 10)
        if t == "theme":
            p["link_wrong"] = r.get("link_wrong", -10)
            p["answered"] = list(s["answers"])
            p["linked"] = list(g["links"])
            p["link_value"] = self.link_value() if self.link_open() else 0
            if st in ("linkdone",):
                p["link"] = r["link"]
            if not team and shown:
                p["so_far"] = [x["answer"] for x in r["questions"][:g["q"] + 1]]
            if host:
                p["link"] = r.get("link")
                p["last"] = self.last_question()
                p["marks"] = [{"team": i, "text": x, "ok": s["marks"].get(i)} for i, x in joined(s["answers"])]
                p["links"] = [dict(l, team=i) for i, l in joined(g["links"])]
            elif shown:
                p["results"] = {i: bool(s["marks"].get(i)) for i in s["answers"]}
                if st == "linkdone":
                    p["links"] = [dict(l, team=i) for i, l in joined(g["links"])]
            if team:
                p["mine"] = s["answers"].get(tid)
                p["my_link"] = (g["links"].get(tid) or {}).get("text")
                p["my_link_value"] = (g["links"].get(tid) or {}).get("value")
                p.pop("links", None)
                if st == "linkdone":
                    p["my_link_ok"] = (g["links"].get(tid) or {}).get("ok")
        elif t == "pounce":
            p["direct"] = s["direct"]
            p["pr"], p["pw"] = r.get("pounce_right", 10), r.get("pounce_wrong", -5)
            p["now"] = self.bounce_team() if st == "bounce" else None
            p["pounced"] = list(s["pounces"]) if (host or st != "open") else []
            p["pounce_count"] = len(s["pounces"])
            p["passed"] = s["passed"]
            p["won"] = s["won"]
            if host or st == "revealed":
                p["pounces"] = [{"team": i, "text": x, "ok": s["marks"].get(i)} for i, x in joined(s["pounces"])]
            if team:
                p["mine"] = s["pounces"].get(tid)
                p["pounces"] = [x for x in p.get("pounces", []) if x["team"] == tid]
        elif t == "rapid":
            p.update(pw=r.get("wrong", -5), out=s["out"], won=s["won"], elapsed=self.rapid_elapsed(), values=r.get("values", [20, 15, 10, 5]),
                     each=r.get("step_seconds", 7), buzzes=s["buzzes"], gained=s.get("gained"))
            if not team and st != "ready":
                p["image"], p["effect"], p["focus"] = "/media/" + self.qn["image"], self.qn.get("effect", "blur"), self.qn.get("focus", [50, 50])
            if role == "screen" and st == "ready":
                p["preload"] = "/media/" + self.qn["image"]
        elif t == "shot":
            p["turn"] = s["order"][g["q"]]
            p["order"] = s["order"]
            p["topics"], p["levels"] = r["topics"], r["levels"]
            p["cells"] = [{"topic": x["topic"], "points": x["points"], "used": i in g["used"]} for i, x in enumerate(r["questions"])]
            p["result"] = s["result"]
            if s["pick"] is not None:
                x = r["questions"][s["pick"]]
                p["picked"] = {"topic": x["topic"], "points": x["points"]}
        elif t == "last":
            p["in"] = list(s["wagers"] if st == "wager" else s["guesses"])
            p["topic"] = q.get("topic", "")
            shots = self.shots() if st in ("shots", "revealed") else []
            p["total"] = len(shots)
            vis = shots if st == "revealed" or host else shots[:s["shown"]]
            p["shots"] = [{k: x[k] for k in ("team", "guess", "r", "ring", "angle")} for x in vis]
            p["shown"] = s["shown"]
            if st == "revealed":
                p["winners"], p["delta"] = s["winners"], s["delta"]
            if host or st in ("shots", "revealed"):
                p["wagers"] = s["wagers"]
            if team:
                p["max"] = self.max_wager(tid)
                p["wager"] = s["wagers"].get(tid)
                p["guess"] = s["guesses"].get(tid)
        return p


class Library:
    """Every quiz is a folder under data/quizzes. Exactly one is live."""

    def __init__(self, data_dir):
        self.cv = threading.Condition(threading.RLock())
        self.dir = Path(data_dir)
        self.quizzes = self.dir / "quizzes"
        self.quizzes.mkdir(parents=True, exist_ok=True)
        self.keys_path = self.dir / "host_keys.json"
        try:
            self.keys = json.loads(self.keys_path.read_text())
        except (OSError, ValueError):
            self.keys = []
        if not any((d / "quiz.json").is_file() for d in self.quizzes.iterdir()):
            shutil.copytree(ROOT / "examples" / "demo", self.quizzes / "test-quiz")
        live = self.dir / "live"
        want = live.read_text().strip() if live.is_file() else ""
        self.game = None
        for slug in [want] + self.slugs():
            if slug in self.slugs():
                try:
                    self.open(slug)
                    break
                except ValueError as e:
                    print("Skipped %s: %s" % (slug, e), file=sys.stderr)
        if not self.game:
            raise ValueError("No playable quiz in %s" % self.quizzes)

    def slugs(self):
        return sorted(d.name for d in self.quizzes.iterdir() if not d.name.startswith(".") and (d / "quiz.json").is_file())

    def folder(self, slug):
        if slug not in self.slugs():
            raise Bad("That quiz no longer exists")
        return self.quizzes / slug

    def open(self, slug):
        with self.cv:
            self.game = Game(self.folder(slug), self.cv)
            self.slug = slug
            (self.dir / "live").write_text(slug)
            self.cv.notify_all()

    def switch(self, slug):
        if slug == self.slug:
            return
        try:
            self.open(slug)
        except ValueError as e:
            raise Bad(str(e))

    def add_key(self):
        k = secrets.token_urlsafe(24)
        self.keys = (self.keys + [k])[-12:]
        self.keys_path.write_text(json.dumps(self.keys))
        os.chmod(self.keys_path, 0o600)
        return k

    def listing(self):
        out = []
        for slug in self.slugs():
            row = {"slug": slug, "live": slug == self.slug, "title": slug, "problem": ""}
            try:
                d = load_quiz(self.quizzes / slug)
                row.update(title=d["title"], rounds=len(d["rounds"]), questions=sum(len(r["questions"]) for r in d["rounds"]), theme=d["theme"]["name"])
            except ValueError as e:
                row["problem"] = str(e)
            out.append(row)
        return out

    @staticmethod
    def unpack(files):
        """Uploaded files (or zips of them) as {name: bytes}. Anything that isn't a quiz file is ignored."""
        found, total = {}, 0
        def keep(name, size, read):
            nonlocal total
            base = name.replace("\\", "/").split("/")[-1]
            ext = os.path.splitext(base)[1].lower()
            if base.startswith(".") or "__MACOSX" in name or base == "state.json" or (ext != ".json" and ext not in IMAGES):
                return
            total += size
            if total > MAX_UPLOAD or len(found) >= 300:
                raise Bad("That upload is too big")
            key = "quiz.json" if ext == ".json" else base
            if key in found:
                raise Bad("Two files are both called %s" % base if ext != ".json" else "Upload one questions file at a time")
            found[key] = read()
        for f in files:
            name = str(f["name"])
            raw = base64.b64decode(f["b64"], validate=True)
            if name.lower().endswith(".zip"):
                try:
                    with zipfile.ZipFile(io.BytesIO(raw)) as z:
                        for i in z.infolist():
                            if not i.is_dir():
                                keep(i.filename, i.file_size, lambda i=i: z.read(i))
                except (zipfile.BadZipFile, RuntimeError, NotImplementedError):
                    raise Bad("That zip file can't be opened")
            else:
                keep(name, len(raw), lambda raw=raw: raw)
        if not found:
            raise Bad("No questions file or pictures in that upload")
        return found

    def save(self, files, slug=""):
        """Check an upload in a scratch folder, then swap it in. Pictures already there are kept."""
        found = self.unpack(files)
        old = self.folder(slug) if slug else None
        if old and slug == self.slug and self.game.g["phase"] != "lobby":
            raise Bad("That quiz is being played. Reset it or finish it first")
        if not old and "quiz.json" not in found:
            raise Bad("A new quiz needs a questions file")
        tmp = self.quizzes / (".new-" + secrets.token_hex(4))
        try:
            shutil.copytree(old, tmp) if old else tmp.mkdir()
            (tmp / "media").mkdir(exist_ok=True)
            for name, raw in found.items():
                (tmp / name if name == "quiz.json" else tmp / "media" / name).write_bytes(raw)
            try:
                data = load_quiz(tmp)
            except ValueError as e:
                raise Bad("Nothing was saved. %s" % e)
            if not old:
                base = re.sub(r"[^a-z0-9]+", "-", norm(data["title"])).strip("-")[:40] or "quiz"
                slug, n = base, 2
                while (self.quizzes / slug).exists():
                    slug, n = "%s-%d" % (base, n), n + 1
            elif slug != self.slug:
                (tmp / "state.json").unlink(missing_ok=True)
            if old:
                gone = self.quizzes / (".old-" + secrets.token_hex(4))
                os.replace(old, gone)
                os.replace(tmp, self.quizzes / slug)
                shutil.rmtree(gone, ignore_errors=True)
            else:
                os.replace(tmp, self.quizzes / slug)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        if slug == self.slug:
            self.game.data = data
            self.game.commit()
        return {"slug": slug, "title": data["title"]}

    def delete(self, slug):
        if slug == self.slug:
            raise Bad("That quiz is live. Make another one live first")
        shutil.rmtree(self.folder(slug))

    def export(self, slug):
        d, buf = self.folder(slug), io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            z.write(d / "quiz.json", "quiz.json")
            for f in sorted((d / "media").glob("*")) if (d / "media").is_dir() else []:
                z.write(f, "media/" + f.name)
        return buf.getvalue()


# ---------- HTTP ----------
class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "PounceAndBounce"
    sys_version = ""
    timeout = 75
    lib = None
    pin = ""
    base_url = ""
    pin_fails = {}
    PAGES = {"/": "team.html", "/host": "host.html", "/screen": "screen.html", "/admin": "admin.html"}

    @property
    def game(self):
        return self.lib.game

    def log_message(self, *a):
        pass

    def send(self, code, body, ctype="application/json", cache="no-store", extra=()):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode() if ctype == "application/json" else body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        for k, v in extra:
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def key(self):
        return self.headers.get("X-Key", "")

    def is_host(self, key):
        return bool(key) and any(secrets.compare_digest(key, k) for k in self.lib.keys)

    def team_id(self):
        k = self.key()
        for t in self.game.s["teams"]:
            if k and secrets.compare_digest(k, t["key"]):
                return t["id"]
        return None

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        try:
            self.route_get()
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            self.close_connection = True

    def route_get(self):
        u = urlsplit(self.path)
        # Route on the path as sent: a proxy login on /admin doesn't read %2F as a slash or ;x as params. Only file names are decoded.
        path, qs = u.path, parse_qs(u.query)
        if path in self.PAGES:
            return self.send(200, (ROOT / "static" / self.PAGES[path]).read_bytes(), "text/html; charset=utf-8")
        if path == "/health":
            return self.send(200, {"ok": True, "teams": len(self.game.s["teams"]), "phase": self.game.g["phase"]})
        if path == "/api/info":
            d = self.game.data
            return self.send(200, {"title": d["title"], "tagline": d.get("tagline", ""), "theme": d["theme"]})
        if path in ("/admin/api/list", "/admin/api/export"):
            if not self.is_host(self.key()):
                return self.send(401, {"error": "PIN needed"})
            with self.lib.cv:
                if path.endswith("list"):
                    return self.send(200, {"quizzes": self.lib.listing()})
                try:
                    raw = self.lib.export(qs.get("slug", [""])[0])
                except Bad as e:
                    return self.send(409, {"error": str(e)})
            return self.send(200, raw, "application/zip")
        if path == "/api/poll":
            return self.poll(qs)
        if path.startswith("/api/qr"):
            return self.send(200, qr_svg(self.join_url()), "image/svg+xml")
        if path.startswith("/static/"):
            return self.file(ROOT / "static", unquote(path[8:]), "public, max-age=604800" if "/fonts/" in path else "no-cache")
        if path.startswith("/media/"):
            if not self.is_host(qs.get("k", [""])[0]):
                return self.send(403, {"error": "Host only"})
            return self.file(self.lib.game.folder / "media", unquote(path[7:]), "private, no-cache", (("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox"),))
        self.send(404, {"error": "Not found"})

    def file(self, base, rel, cache, extra=()):
        f = (base / rel).resolve()
        if base.resolve() not in f.parents or not f.is_file():
            return self.send(404, {"error": "Not found"})
        self.send(200, f.read_bytes(), TYPES.get(f.suffix.lower(), "application/octet-stream"), cache, extra)

    def join_url(self):
        if self.base_url:
            return self.base_url
        host = self.headers.get("Host", "")
        name = host.split(":")[0]
        if name in ("localhost", "127.0.0.1"):
            return "http://%s:%s" % (lan_ip(), self.server.server_port)
        return "%s://%s" % (self.headers.get("X-Forwarded-Proto", "http"), host)

    def poll(self, qs):
        role = qs.get("role", [""])[0]
        try:
            since = int(qs.get("v", ["0"])[0])
        except ValueError:
            since = 0
        end = time.time() + 20
        with self.lib.cv:
            while True:
                G, tid = self.game, None      # the live quiz can change while we wait
                if role == "team":
                    tid = self.team_id()
                    if not tid:
                        out = (401, {"error": "Join again"})
                        break
                    G.seen[tid] = time.time()
                elif role not in ("host", "screen") or not self.is_host(self.key()):
                    out = (401, {"error": "PIN needed"})
                    break
                left = end - time.time()
                if G.s["v"] != since or left <= 0:
                    v = G.view(role, tid)
                    if role != "team":
                        v["join"] = self.join_url()
                    if role == "host":
                        v["slug"], v["quizzes"] = self.lib.slug, self.quiz_names()
                    out = (200, v)
                    break
                G.cv.wait(min(left, 5))
        self.send(*out)

    def quiz_names(self):
        out = []
        for slug in self.lib.slugs():
            try:
                title = json.loads((self.lib.quizzes / slug / "quiz.json").read_text(encoding="utf-8-sig"))["title"]
            except (OSError, ValueError, KeyError, TypeError):
                title = slug
            out.append({"slug": slug, "title": str(title)})
        return out

    def do_POST(self):
        try:
            self.route_post()
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            self.close_connection = True

    def route_post(self):
        try:
            n = int(self.headers.get("Content-Length", 0))
        except ValueError:
            n = -1
        path = urlsplit(self.path).path
        big = path == "/admin/api/upload" and self.is_host(self.key())
        if not 0 <= n <= (MAX_UPLOAD * 4 // 3 + 100000 if big else 4096):
            self.close_connection = True
            return self.send(413, {"error": "Too big"})
        try:
            p = json.loads(self.rfile.read(n) or b"{}")
            if not isinstance(p, dict):
                raise ValueError
        except ValueError:
            return self.send(400, {"error": "Bad request"})
        with self.lib.cv:
            G = self.game
            try:
                if path == "/api/join":
                    t = G.join(p.get("name", ""), p.get("code"))
                    out = (200, {"key": t["key"]})
                elif path == "/api/pin":
                    out = self.login(p)
                elif path == "/api/team":
                    tid = self.team_id()
                    if not tid:
                        out = (401, {"error": "Join again"})
                    else:
                        G.team_move(tid, p.get("kind"), p)
                        out = (200, {"ok": True})
                elif path == "/api/host":
                    if not self.is_host(self.key()):
                        out = (401, {"error": "PIN needed"})
                    else:
                        if p.get("a") == "switch":
                            self.lib.switch(p.get("slug"))
                        else:
                            G.host_move(p.get("a"), p)
                        out = (200, {"ok": True})
                elif path in ("/admin/api/upload", "/admin/api/delete"):
                    if not self.is_host(self.key()):
                        out = (401, {"error": "PIN needed"})
                    elif path.endswith("upload"):
                        out = (200, self.lib.save(p["files"], p.get("slug") or ""))
                    else:
                        self.lib.delete(p.get("slug"))
                        out = (200, {"ok": True})
                else:
                    out = (404, {"error": "Not found"})
            except Bad as e:
                out = (409, {"error": str(e)})
            except (KeyError, TypeError, IndexError, OverflowError, AttributeError, binascii.Error):
                out = (400, {"error": "Bad request"})
        self.send(*out)

    def login(self, p):
        now = time.time()
        who = self.headers.get("CF-Connecting-IP") or self.client_address[0]
        fails = [x for x in self.pin_fails.get(who, []) if now - x < 60]
        if len(self.pin_fails) > 2000:
            self.pin_fails.clear()
        self.pin_fails[who] = fails
        if len(fails) >= 10:
            raise Bad("Too many tries. Wait a minute")
        if not secrets.compare_digest(str(p.get("pin", "")).encode(), self.pin.encode()):
            fails.append(now)
            raise Bad("Wrong PIN")
        return 200, {"key": self.lib.add_key()}


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


class Server(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 64

    def handle_error(self, request, client_address):
        if not isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError)):
            super().handle_error(request, client_address)


def make_server(host, port, pin, data_dir, base_url=""):
    lib = Library(data_dir)
    h = type("H", (Handler,), {"lib": lib, "pin": pin, "pin_fails": {}, "base_url": base_url.rstrip("/")})
    srv = Server((host, port), h)

    def ticker():
        while True:
            time.sleep(0.25)
            try:
                lib.game.tick()
            except Exception as e:  # the clock must survive anything
                print("tick:", repr(e), file=sys.stderr)
    threading.Thread(target=ticker, daemon=True).start()
    return srv, lib


def main():
    ap = argparse.ArgumentParser(description="Pounce and Bounce quiz server")
    ap.add_argument("--lan", action="store_true", help="let phones on the same network connect")
    ap.add_argument("--port", type=int, default=int(os.environ.get("PORT", 8025)))
    ap.add_argument("--data", default=os.environ.get("DATA_DIR", str(ROOT / "data")))
    a = ap.parse_args()
    pin = os.environ.get("HOST_PIN") or "%06d" % secrets.randbelow(1000000)
    base = os.environ.get("BASE_URL", "").rstrip("/")
    try:
        srv, lib = make_server("0.0.0.0" if a.lan else "127.0.0.1", a.port, pin, a.data, base)
    except (ValueError, OSError) as e:
        sys.exit("Could not start: %s" % e)
    where = base or "http://%s:%d" % (lan_ip() if a.lan else "localhost", a.port)
    here = "http://localhost:%d" % a.port
    print("\n  Live quiz  %s\n\n  Teams      %s\n  Projector  %s/screen\n  Host       %s/host\n  Quizzes    %s/admin\n  Host PIN   %s\n" %
          (lib.slug, where, here, where, here, "(from HOST_PIN)" if os.environ.get("HOST_PIN") else pin), flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped. Scores are saved; start again to carry on.")


if __name__ == "__main__":
    main()
