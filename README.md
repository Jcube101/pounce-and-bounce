# Pounce and Bounce

Host a live team quiz from a laptop, a projector and one phone per team. It runs on any Python 3.9 or later with nothing to install.

- **Projector:** questions, timers, buzzes and scores. Never the answers.
- **Host phone:** answers, right and wrong, manual points, undo, reset, removing a team.
- **Team phones:** answer box, pounce, buzzer, topic picker, wagers. Questions are never sent to them, so there is nothing to copy.

| Page | Who | PIN |
|---|---|---|
| `/` | Teams | No |
| `/screen` | Projector | Yes |
| `/host` | You | Yes |
| `/admin` | You, to add, update, download or delete quizzes | Yes |

One quiz is live at a time. Switch from **Scores & tools** on the host page. Each quiz keeps its own teams and scores.

## Running it

Pick one. All three use the same quiz.

### 1. Live on a server

The laptop needs only a browser. Open `/screen` on it for the projector and `/host` on your phone. Teams scan the QR code in the lobby.

The app listens on localhost only, so put a tunnel or reverse proxy in front. Copy `.env.example` to `.env`, set it to mode 600, and use `deploy/pounce-and-bounce.service` as a systemd user unit. Protect `/admin` with a login at the proxy as well as the PIN. Leave `/`, `/screen`, `/host` and `/api` open so teams can play. The app matches the path exactly as sent, so an encoded form such as `/admin%2Fapi` is a 404, never the admin pages.

### 2. Offline on a laptop

For a venue with no internet. The laptop runs the app and a phone hotspot carries the traffic.

1. Before the event, download the quiz from `/admin` to the laptop.
2. At the venue, turn on a phone hotspot. Connect the laptop and every team phone to it.
3. Start the app. On a Mac, double-click `start-mac.command`. On Windows, double-click `start-windows.bat`. Anywhere else, run `python3 server.py --lan`. It prints the addresses and a host PIN, and starts with a demo quiz.
4. Open `/admin` on the laptop, upload the quiz, then make it live.
5. Open the projector page. The code on screen now points to the laptop.

The first time:

- **Mac:** macOS may refuse `start-mac.command` as being from an unidentified developer. Right-click the file, choose Open, then click Open in the box. You only do this once. When it asks whether Python may accept incoming network connections, click Allow.
- **Windows:** Windows Security asks whether to let Python through the firewall. Tick Private networks and click Allow access. If the hotspot is listed as a public network, tick Public networks too.

If you refused the prompt, phones cannot reach the laptop. Allow Python in the firewall settings and start again. Test all of this at home first. Some phones limit how many devices can join, or stop them reaching each other.

### 3. Paper fallback

If the laptop, the hotspot or the app fails, run the quiz by hand.

1. Before the event, download the quiz from `/admin` and keep `quiz.json` on your phone or on paper. It has every question, every answer and the points each round pays.
2. Give each team a pen and a sheet. Read the question aloud, time it yourself and have teams write their answer.
3. Mark the answers and keep a score sheet, using each round's `rules` lines.
4. Rapid Fire needs its pictures. Show them from the quiz's `media` folder on any screen, or skip that round.

## Write a quiz

A quiz is one JSON file plus its pictures. Copy `examples/demo/quiz.json`, change it, and upload it at `/admin`. See [docs/QUIZ_FORMAT.md](docs/QUIZ_FORMAT.md). Mistakes are listed and nothing is saved until they are fixed.

Quizzes live in `data/`, which Git ignores because it holds the answers. Use **Download** in `/admin` to keep a copy somewhere else.

## Teams and scores

Teams stay in the order they joined everywhere: the team bar, the lobby, the host's lists and Scores & tools, and the markers and columns. Ranking by score applies only to the scoreboard and final screens, and to the "4th of 8" on a team's phone. Equal scores share a rank. Two rounds have their own order: Call Your Shot picks lowest score first, and the Last Shot reveal goes furthest guess first.

**Remove a team** at any time from Scores & tools. Tap Remove team, then tap again to confirm.

- Its points are wiped, so it drops out of the standings. Other teams keep theirs.
- Its phone goes back to the join page. Undo cannot bring it back.
- If it was a team's turn, the turn passes on. In Call Your Shot the round ends when each remaining team has had a turn, and questions the team would have had stay unused.
- Removing the last team returns to the lobby.

[SPEC.md](SPEC.md) has the rule for each round type.

**The final** fills the projector with the winner's colour. Confetti in every team's colour falls for about 6 seconds, then settles. The winner's name appears in large type above the ranked table, and a tie names every joint winner. A winning team's phone shows "You won" and a short burst of confetti. There is no sound. If the device asks for reduced motion, the confetti is a still scatter that does not fall.

## Tests

    python3 -m pytest tests

MIT licence. Fira Sans is included under the SIL Open Font License.
