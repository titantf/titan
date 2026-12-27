# Slender Fortress

The source of the Slender Fortress mode of the Multi-Mod server (titantf/titan#43) is on our fork,
[titantf/Slender-Fortress-Modified-Versions](https://github.com/titantf/Slender-Fortress-Modified-Versions),
branch `titan` (titantf/titan#1737). It is Slender Fortress Modified Versions by Mentrillum (Kenzzer,
KitRifty), GPL-3.0. What we changed: the fork's README, or the
[comparison with upstream](https://github.com/titantf/Slender-Fortress-Modified-Versions/compare/7bc3ade024d3248aa8f0444a57f717e89e41a031...titan).

| Part | Version | From | Where |
|---|---|---|---|
| Slender Fortress and More Colors include | 1.8.0 Alpha 2.73d (commit 7bc3ade0) with our changes | the fork, at `SF2_COMMIT` of `fork.env` | `source/`, fetched, not in git |
| CBaseNPC includes | 1.15.4.126 | https://github.com/TF2-DMB/CBaseNPC | `include/cbasenpc.inc`, `include/cbasenpc/` |
| CollisionHook include | 1.4.0.102 | https://github.com/voided/CollisionHook | `include/collisionhook.inc` |

`game/scripts/fetch-sf2.sh` fetches exactly the pinned commit into `source/` and keeps it while the pin
is the same. `game/scripts/compile-sf2.sh` (CI, the plugin releases and `game/server/setup-addons.sh`) runs
it and builds, never from `server/plugins/*.sp` like the other server plugins. Run it by hand before
`bun run game:test` and before a build of the launcher pack `mode-sf2`: both read the source. The extension
builds the includes belong to are pinned by sha256 in `setup-addons.sh`; the extension, include and
gamedata versions move together.

## Change the plugin

1. Commit to the branch `titan` of the fork; its own build must pass. Never force-push it: a commit
   pinned here must stay on it.
2. Put the full id of that commit in `SF2_COMMIT` of `fork.env` and push titan. That push makes a new plugin
   release. Going back is the same step with the older id.

`.github/workflows/slender-upstream.yml` looks at upstream once a day and reports new commits and releases
in an issue. It merges nothing: to take something, merge or cherry-pick it on the fork, set
`SF2_UPSTREAM_COMMIT` when the fork moves to a newer upstream version, then step 2.

What it needs on the server, all required (the plugin does not load without them):

- extensions: TF2Items (`game/vendor/lock.json`), CBaseNPC and CollisionHook (`setup-addons.sh`),
  DHooks, SDKHooks, SDKTools and ClientPrefs (in SourceMod 1.12);
- plugins: `tf2attributes` (`TITAN_MODE=x1000`, `setup.sh`) and `nativevotes` (`TITAN_HUB_PLUGINS`);
- gamedata `sf2.txt`, `cbasenpc.txt`, `collisionhook.txt`, `tf2.items.txt`, `tf2.attributes.txt`.

SteamWorks and SteamTools are optional (the game description); the `store` includes are not used.

## On the server

A new `sf2.smx` comes with the plugin releases (`plugin-release.sh`, `plugin_github.py`): it replaces the
one in `plugins/disabled/slender/` and loads with the next Slender map. The boss files (`configs/sf2`, #2726) and the
texts (`translations/sf2.phrases.txt`, #2864) come with the same release.

`setup-addons.sh` builds it on every run with `TITAN_MODE=x1000` and `TITAN_GAMEMODES=1` (the
pinned compiler) into `plugins/disabled/slender/sf2.smx`, which `map-cfg/slender/slender_.cfg` loads
on `slender_` maps. The x1000 servers run the 32-bit `srcds_run`, so the extensions are the 32-bit
builds (CBaseNPC 1.15.4.130, titantf's fork, #1289) of the pinned CBaseNPC and CollisionHook releases, each with its gamedata. The `Slender Fortress`
group of `game/custom/hub/umc_mapcycle.txt` puts one `slender_` map in each map vote; the maps, the
FastDL content and the credits are in `docs/game/SLENDER.md`.

- `gamedata/sf2.txt` is upstream master's of 16 Dec 2026 (the current TF2 update), not yet checked
  against `bin/server_srv.so`; `gamedata/cbasenpc.txt` is the CBaseNPC 1.15.4.126 release's.
- `configs/sf2/` (boss profiles and packs, class stats, special rounds, restricted weapons) and
  `translations/sf2.phrases.txt` are this repo's; the plugin logs an error without `class_stats.cfg`
  and does not load without its phrases.
- `sf2bots` and `sf-botslay`, which `slender_.cfg` loads after it, stay the old archive's.
