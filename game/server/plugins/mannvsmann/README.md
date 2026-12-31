# MannVsMann

MannVsMann 1.22.6 by Mikusch ([Mikusch/MannVsMann](https://github.com/Mikusch/MannVsMann), GPL-3.0): player against player with
the money and upgrades of Mann vs. Machine, on the `ctf_` maps of the Multi-Mod vote. Servers with `TITAN_MODE=x1000` and
`TITAN_GAMEMODES=1` run our build of it (titantf/titan#6331).

| File | What it is |
|---|---|
| `pin.env` | Upstream's repository, commit and version, and the two includes it needs |
| `sound.patch` | The only change: its sound hook leaves the sounds of players alone |

## Why

The hook keeps the sounds of revive markers and money packs from the other team, and for that it asked every sound's entity for
its class name. A player who is just leaving, at a map change, has a number but no class name any more, so each such sound was a
script error (`Entity 7 (7) is invalid`). Players are never a marker or a pack, so their sounds are not looked at.

## Change the plugin

- `sound.patch` is a `git diff -U0` against upstream's source with LF line endings. It has no context lines, so make it again for
  another upstream commit.
- A newer upstream version: change `pin.env`, the release in `game/server/setup-addons.sh` (`M_MVM`, the phrases and upgrades) and
  `gamedata/mannvsmann.txt`.

`game/scripts/compile-mannvsmann.sh` builds it, in CI, in the plugin releases and in `setup-addons.sh`, which puts it into
`plugins/disabled/mannvsmann/`. A server takes it from the releases once `plugin-pull-install.sh` has run with this change.

`sm plugins list` names the build: `1.22.6-titan-<8 characters>`. Upstream's own build is `1.22.6`.
