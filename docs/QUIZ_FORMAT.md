# Quiz format

    {
      "title": "Friends Night",
      "tagline": "Shown under the title.",
      "theme": { "name": "classic", "colors": { "bg": "#ffc53d" } },
      "rounds": [ ... ]
    }

`theme.name` is `classic` (columns) or `target` (shooting target). `colors` is optional: `bg`, `panel`, `ink`, `soft`, `accent`, `accent-ink`, `answer`.

Every round has `type`, `title`, `blurb`, `rules` (a list of lines) and `questions`. Every question has `answer` and may have `note`, shown with the answer. `accept` lists spellings to mark right automatically; the host always confirms before points are given.

| `type` | What happens | Settings |
|---|---|---|
| `theme` | All teams write answers that share a hidden link | `seconds`, `right`, `link`, `link_accept`, `link_points` (points by questions revealed), `link_wrong` |
| `pounce` | One team gets it direct, others pounce, then it bounces | `seconds`, `bounce_seconds`, `right`, `pounce_right`, `pounce_wrong` |
| `rapid` | A picture clears while its value drops; first buzz answers | `values`, `step_seconds`, `answer_seconds`, `wrong` |
| `shot` | Each team picks a topic and a value; wrong loses it | `seconds`, `topics`, `levels` |
| `last` | Teams wager, then guess a number; closest wins | `seconds`, `min_cap` (smallest wager limit) |

- `rapid` questions need `image` (a file name), `effect` (`blur`, `zoom` or `pixel`) and, for zoom, `focus` as `[% across, % down]`.
- `shot` questions need `topic` and `points` that are on the board. Each square is used once.
- `last` has exactly one question. Its `answer` is a plain number and `topic` is shown before the wager.
- `pounce` and `shot` need at least one question per team, or some teams miss a turn. The host page warns you.
