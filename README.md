# Pounce and Bounce

Host a live team quiz from a laptop, a projector and one phone per team. It runs on any Python 3.9 or later with nothing to install.

- **Projector:** questions, timers, buzzes and scores. Never the answers.
- **Host phone:** answers, right and wrong, manual points, undo, reset.
- **Team phones:** answer box, pounce, buzzer, topic picker, wagers. Questions are never sent to them, so there is nothing to copy.

## Start

    python3 server.py --lan

On a Mac, double-click `start-mac.command`. On Windows, double-click `start-windows.bat`. It prints the addresses and a host PIN, and starts with a demo quiz.

| Page | Who | PIN |
|---|---|---|
| `/` | Teams | No |
| `/screen` | Projector | Yes |
| `/host` | You | Yes |
| `/admin` | You, to add, update, download or delete quizzes | Yes |

One quiz is live at a time. Switch from **Scores & tools** on the host page. Each quiz keeps its own teams and scores.

## Write a quiz

A quiz is one JSON file plus its pictures. Copy `examples/demo/quiz.json`, change it, and upload it at `/admin`. See [docs/QUIZ_FORMAT.md](docs/QUIZ_FORMAT.md). Mistakes are listed and nothing is saved until they are fixed.

Quizzes live in `data/`, which Git ignores because it holds the answers. Use **Download** in `/admin` to keep a copy somewhere else.

## Run without internet

1. Before the event, download the quiz from `/admin` to the laptop.
2. At the venue, turn on a phone hotspot. Connect the laptop and every team phone to it.
3. Start the app on the laptop, open `/admin` there and upload the quiz, then make it live.
4. Open the projector page. The code on screen now points to the laptop.

Test this at home first. Some phones limit how many devices can join, or stop them reaching each other. If macOS or Windows asks, allow incoming connections.

## Put it on a server

The app listens on localhost only, so put a tunnel or reverse proxy in front. Copy `.env.example` to `.env`, set it to mode 600, and use `deploy/pounce-and-bounce.service` as a systemd user unit. Protect `/admin` with a login at the proxy as well as the PIN. Leave `/`, `/screen`, `/host` and `/api` open so teams can play.

## Tests

    python3 -m pytest tests

MIT licence. Fira Sans is included under the SIL Open Font License.
