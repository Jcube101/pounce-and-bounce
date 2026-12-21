# Spec

**Goal:** one person hosts a live quiz for up to 8 teams, on any network, without installing anything.

- One live quiz at a time; many stored. Each is a folder: `data/quizzes/<slug>/quiz.json`, `media/`, `state.json`.
- Five round types: hidden theme, pounce and bounce, buzzer pictures, topic board, closest number.
- Points are a log of entries, never a stored total. Undo restores a snapshot.
- Phones hold no question text and no answers. The server decides everything, including who buzzed first.
- Every step is saved, so a restart resumes the game.

**Not included:** accounts, audio, several live quizzes at once.
