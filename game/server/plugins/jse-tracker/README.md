# JSE Tracker

Jump Server Essentials - Tracker 0.3.4 by AI ([Jump-Academy/jse](https://github.com/Jump-Academy/jse), GPL-3.0): the courses of a
Jump map, for `!progress`, `!whereami`, `!whereis` and `!goto`. Servers with `TITAN_MODE=x1000` and `TITAN_GAMEMODES=1` run our
build of it (titantf/titan#3540).

| File | What it is |
|---|---|
| `pin.env` | Upstream's repository, commit and version |
| `sqlite.patch` | The change: the layouts are in the server's SQLite database `storage-local`, not in a MySQL database `jse` |
| `include/` | The few functions of SMLib and Multi-Colors it calls, written here |

The patch also skips the end point of a course that has none (`jump_fox`), counts the courses, so those without a name are
"Course 1", "Course 2", asks again after 5 minutes when the layout site does not answer, and finds a map that the site spells
with other capital letters (`jump_QuBA` for `jump_quba`).

The layouts come from `api.jumpacademy.tf`, once per map. A map without one there has no courses: `!progress` says so.
Progress is kept until the player leaves.

## Change the plugin

- `jse_teleport` and `jse_scoreboard` on the servers were built against the natives of this version. A newer upstream version has
  other ones, so it needs new builds of those too.
- `sqlite.patch` is a `git diff -U0` against upstream's source with LF line endings. It has no context lines, so make it again for
  another upstream commit.

`game/scripts/compile-jse-tracker.sh` builds it, in CI, in the plugin releases and in `setup-addons.sh`, which puts it into
`plugins/disabled/jump/`. `map-cfg/jump/jump_.cfg` loads it there. The plugin releases replace that copy; it loads with the next
Jump map. A server takes it from the releases once `plugin-pull-install.sh` has run with this change.
