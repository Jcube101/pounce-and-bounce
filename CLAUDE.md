# Working on this repo

- `server.py`: `Game` (rules and scoring), `Library` (stored quizzes), `Handler` (HTTP). `qr.py`: QR codes.
- `static/`: plain JS, no build step. `themes.js` holds each theme's projector picture and buzzer.
- Standard library only. Do not add dependencies: the offline backup relies on it.
- Updates reach browsers by long polling `/api/poll`. Anything that changes state must hold the lock and call `commit()`.
- Never send question text or unrevealed answers to the `team` role. `test_full_game` checks this.
- Never commit `data/` or a real quiz. Real answers must stay out of Git history.
- The live site serves `static/` from this folder on every request, so a branch checked out here goes live. Build in a worktree (`git worktree add ../pounce-and-bounce-<name> -b <name>`). After merging, pull here and restart the service together.
- Before merging a UI change, check projector text size at 1280×720: measure the drawn size in a browser, because overlap checks miss text that has shrunk.
- Run `python3 -m pytest tests` before every merge.
