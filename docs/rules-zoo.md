# Rules zoo and the sandbox table

`?fixture=<name>` opens the sandbox table instead of the Salt Vault. It is a
normal hosted session (journal, game log, host rollback, seat links), but its
state is a free-form board that GM edits can change directly.

Names:

- `zoo/<id>`: a bundled fixture from `src/content/zoo/fixtures.ts`. The
  [zoo index](../zoo.html) lists them with what to look at.
- `local/<name>`: a fixture saved from the table with *Save as fixture*. It
  lives in this browser's localStorage under `libregloom-fixture:<name>`.
- `salt-vault`: the Salt Vault room and starting figures, for trying GM edits
  on the room the encounter uses.

`?labels=chips|pips|compact` picks one of three figure label styles while the
choice is open.

## GM mode

The checkbox in the sidebar sends a `sandbox-gm` command, so turning it on
or off is a log entry. With it on, every edit is allowed and logged with a
`GM:` prefix: place, remove or move any figure, HP, conditions, elite,
initiative, shield and retaliate, card zones and uses, elements, objectives,
doors and loot. Without it, a seat acts for its own character and summons,
the host also runs unclaimed characters, and anyone may change elements and
doors.

Rule helpers preview an action before it is confirmed: move, jump and fly
reach (difficult terrain costs 2, traps and hazards are noted), push and pull
end hexes, single and multi-target attacks with range and line of sight, AoE
patterns with rotation, and a measure tool that draws the sight line. A
confirmed preview becomes one `sandbox-edit` command.

Not automated, and left to a ruling through GM edits: monster AI and focus,
attack modifier decks, ties between monster sets, scenario rules and
special conditions beyond the eight basic ones.

## Fixture format

A fixture is JSON (`schema: 1`). Required fields are `id`, `title`,
`category`, a one-line `look` note, `map` and `figures`.

`map` is a list of rows of space-separated tokens in odd-r offset
coordinates: odd rows sit half a hex to the right. A token is one terrain
character with an optional room letter prefix (default `A`):

| Token | Meaning |
|---|---|
| `.` | floor |
| `#` | obstacle |
| `^` | trap (damage from `trapDamage`, default 3) |
| `~` | hazardous terrain |
| `:` | difficult terrain |
| `\|` | closed door |
| `$` | one coin |
| `-` | no hex |

Rooms listed in `hidden` stay unrevealed until a door into them opens.

Figures give `at: [column, row]` in the same offset coordinates, plus `id`,
`name`, `kind` (`hero`, `monster`, `summon`), `hp` and optional `seat`,
`owner`, `group`, `standee`, `elite`, `flying`, `initiative`, `conditions`,
`shield`, `retaliate` and `look` (a model name). `hands` maps a hero id to
`hand`, `active`, `discard` and `lost` card ids from the zoo deck
(`src/content/zoo/deck.json`) or from the fixture's own `cards`. `elements`,
`objectives`, `round` and `focus` (the figure, card half and tool to preview
on load) are optional.

Saving a table writes the same format. Two things do not round-trip: a stack
of more than one coin on a hex, and doors that were opened (they save as
floor).

All zoo content is original. Do not add text, art or data from any
published game.
