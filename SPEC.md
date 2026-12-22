# Spec

**Goal:** one person hosts a live quiz for up to 8 teams, on any network, without installing anything.

- One live quiz at a time; many stored. Each is a folder: `data/quizzes/<slug>/quiz.json`, `media/`, `state.json`.
- Five round types: hidden theme, pounce and bounce, buzzer pictures, topic board, closest number.
- Points are a log of entries, never a stored total. Undo restores a snapshot.
- Phones hold no question text and no answers. The server decides everything, including who buzzed first.
- Every step is saved, so a restart resumes the game.

**Order**
- Teams are stored and sent in join order, each with its score and rank. Equal scores share a rank.
- Every list, bar, marker and column uses join order. Screens sort in three places only: the scoreboard and final (highest score first), Call Your Shot picks (lowest score first, fixed when the round starts) and the Last Shot reveal (furthest guess first).

**Removing a team** (any phase, from Scores & tools, two taps)
- Its log entries are deleted, so its points go and it leaves the standings. Nobody else is re-scored.
- Its key stops working (401), so its phone returns to the join page. Undo history is cleared, and the step number moves on so earlier taps are refused.
- Removing the last team returns the game to the lobby.
- Hidden link: its answers, marks and link are dropped.
- Pounce and bounce: if it was the direct team, the question passes to the next team in join order, and while the question is open any pounce that team had in is dropped. After the bounce is over the direct team steps back instead, so the next question still goes to the team that was due it. Later direct teams rotate on from the previous one among the teams left. It leaves the pounces, the passes and the bounce order. If it was answering the bounce, the timer stops and the bounce moves on.
- Rapid Fire: its buzzes and its place in the out list are dropped. If it held the first buzz, the next buzzer takes over with a fresh timer, or the round goes back to running if nobody else buzzed.
- Call Your Shot: it leaves the pick order. If it was its turn, the board returns for the next team, and an unanswered pick goes back on the board. Questions it would have had stay unused, squares it already used stay used, and the round ends when each remaining team has had a turn.
- Last Shot: its wager and guess are dropped, and its shot leaves the reveal if it was already shown.

**Paths:** routes match the path exactly as sent. Only file names under `/static/` and `/media/` are decoded. A proxy login on `/admin` and the app therefore agree on what is admin, and `/admin%2Fapi%2Fexport` and `/admin;x` are 404s.

**Not included:** accounts, audio, several live quizzes at once.
