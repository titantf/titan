# Live server commands (snapshot, 2026-12-21)

Every `sm_` command of the plugins that the live server listed in `sm plugins list` on
2026-12-21 (titan plugins `3.1.0.136`): 531 commands. This is a hand-made snapshot, not
generated output. For `main`, the generated references are
`apps/fumadocs/content/docs/commands.mdx` (player commands) and
[../../ops/staff-commands.md](../../ops/staff-commands.md) (staff commands), from
`scripts/game/docs-gen.ts`.

- [titan.md](titan.md): the titan plugins, read from the `plugins-v3.1.0.136` tag and
  `game/server/plugins`. Aliases of one handler share a row.
- [third-party.md](third-party.md): stock SourceMod 1.12, Ultimate Mapchooser and the
  third-party plugins, one row per command, with where each was read. A player command
  shows on the website's commands page once its row has a description.
- [server-plugins.md](server-plugins.md): the same table for votes, MvM waves, the Amplifier,
  freerun, the Idle server and Bowling.
- [fight-plugins.md](fight-plugins.md): the staff commands of plugins that are only on the servers
  and change a fight, such as rate of fire and a forced RTD effect.

Slender Fortress loads on its own maps only, so the plugin list of that day did not have it.
Its player commands were added on 2026-12-27 from the source in
`game/server/plugins/slender/fork.env` and are not in the 531.

The player commands of the plugins that `game/server/setup.sh` builds from
`game/server/plugins` were compared with their source on 2026-12-29: the ones that were
missing (votes, MvM wave votes, trade chat, Amplifier, freerun, the Idle server) are in
[third-party.md](third-party.md) and [server-plugins.md](server-plugins.md) now and are not
in the 531 either.

The staff commands that the live MvM servers had loaded on 2026-12-29 were compared with
`include/titan/cheat-commands.inc` (titantf/titan#5103). The missing ones that change a fight, and
the others of the same plugins, are in [fight-plugins.md](fight-plugins.md) now and are not in the 531
either: rate of fire, RTD, projectile size and stop, spells, bunny hop and Attack on Teufort.
`scripts/game/cheat-commands.test.ts` sees a command of a plugin that is only on the servers through
its row there, so a new plugin of that kind needs its rows.

Flags are SourceMod admin flag letters (`a` reservation, `b` generic, `c` kick, `d` ban,
`e` unban, `f` slay, `g` changemap, `h` convars, `i` config, `j` chat, `k` vote, `m` rcon,
`n` cheats, `t` custom6, `z` root).

## Collisions

Two plugins on the live server register each of these names. The titan plugin answers a
player first, with a command listener that stops the other one:

| Command | Answers | Stopped |
| --- | --- | --- |
| `sm_help` | Titan Players | Admin Help |
| `sm_settings` | Titan Players | Client Preferences (`!cookies` still opens its menu) |
| `sm_trail`, `sm_trails` | Titan Items | Trails Chroma |

`scripts/game/collisions.ts` reads [third-party.md](third-party.md),
[server-plugins.md](server-plugins.md) and the Hub plugins that
`game/server/setup.sh` builds (`scripts/game/hub-regs.ts`), so a new overlap fails the check.

## Not covered

- No source or documentation found: Titan 2 - Pose, Titan.TF - Models, Noise Maker
  Player, SM Voice Amount, [TF2]Be Merasmus!.
- Partly known: Titan.TF - Vote Mute/Silence (only `sm_votemute`), Titan.TF - Resize
  (only the commands in `configs/admin_overrides.cfg`). Titan.TF - Be the Robot and
  Titan.TF - Destroy Buildings are inferred from the plugins they appear to rebuild.
- No `sm_` command: stuck (Erreur 500) registers `stuck` and `unstuck`.
- The titan plugins that were not in the live list (Titan Chat, Economy, Cosmetics, Plus,
  Admin, Battle Pass, Bounty, Challenges, Missions, MvM, HUD, Content) are left out.

`sm cmds <plugin>` on the server gives the exact list of any plugin above.
