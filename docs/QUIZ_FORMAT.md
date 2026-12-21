# Quiz format

A quiz is a `quiz.json` plus the pictures it names, kept in a `media` folder.

    {
      "title": "Friends Night",
      "tagline": "Shown under the title.",
      "theme": { "name": "classic", "colors": { "bg": "#ffc53d" } },
      "rounds": [ ... ]
    }

`title` and a list of `rounds` are required. `tagline` is optional. `theme` is optional: `theme.name` is `classic` (columns, the default) or `target` (shooting target). `colors` is optional: `bg`, `panel`, `ink`, `soft`, `accent`, `accent-ink`, `answer`. Each must be `#` and six hex digits, such as `#1b3be0`.

Every round needs `type`, `title` and `questions`. `blurb` and `rules` (a list of lines) are optional and shown on the round's intro. Every question needs `answer`, and `q` (the question text) unless the round is `rapid`. It may have `note`, shown with the answer. `accept` is a list of spellings to mark right automatically; the host always confirms before points are given.

| `type` | What happens | Settings |
|---|---|---|
| `theme` | All teams write answers that share a hidden link | `seconds`, `right`, `link`, `link_accept`, `link_points` (points by questions revealed), `link_wrong` |
| `pounce` | One team gets it direct, others pounce, then it bounces | `seconds`, `bounce_seconds`, `right`, `pounce_right`, `pounce_wrong` |
| `rapid` | A picture clears while its value drops; first buzz answers | `values`, `step_seconds`, `answer_seconds`, `wrong` |
| `shot` | Each team picks a topic and a value; wrong loses it | `seconds`, `topics`, `levels` |
| `last` | Teams wager, then guess a number; closest wins | `seconds`, `min_cap` (smallest wager limit) |

- `rapid` questions need `image`: a file name in `media`, with no folder in it. The file must exist. `effect` is `blur` (the default), `zoom` or `pixel`. For zoom, `focus` is `[% across, % down]` and defaults to `[50, 50]`.
- `shot` needs `topics` and `levels`, both lists. Its questions need a `topic` and `points` that are on the board. Each square is used once.
- `last` has exactly one question. Its `answer` is a plain number, with no quotes or commas, and `topic` is shown before the wager.
- `pounce` and `shot` need at least one question per team, or some teams miss a turn. The host page warns you.
