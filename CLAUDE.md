# Working on this repo

- `server.py`: `Game` (rules and scoring), `Library` (stored quizzes), `Handler` (HTTP). `qr.py`: QR codes.
- `static/`: plain JS, no build step. `themes.js` holds each theme's projector picture and buzzer.
- Standard library only. Do not add dependencies: the offline backup relies on it.
- Updates reach browsers by long polling `/api/poll`. Anything that changes state must hold the lock and call `commit()`.
- Never send question text or unrevealed answers to the `team` role. `test_full_game` checks this.
- Never commit `data/` or a real quiz. Real answers must stay out of Git history.
- Run `python3 -m pytest tests` before every merge.
