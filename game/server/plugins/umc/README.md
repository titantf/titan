# Ultimate Mapchooser (vendored)

The map vote, nominate and rtv of the x1000 Hub (`TITAN_HUB_PLUGINS` with `umc-core`).

- Source: [Steell/Ultimate-Mapchooser](https://github.com/Steell/Ultimate-Mapchooser) at `3e42e29d`
  (11 Feb 2023, version 3.8.2), GPL-3.0 (`LICENSE.txt`). Only the ten plugins the Hub loads and the
  four includes they need are kept.
- Changes from upstream: `UMC_DEBUG 0` in `include/umc-core.inc` (titantf/titan#827). The old
  archive builds (3.4.6-dev) had it on and wrote 5 to 30 MB of `DEBUG` lines a day to `UMC_<date>.log`.
- `umc-rockthevote.sp` counts only active players (titantf/titan#1408): AFK players are neither in the number
  needed nor in the votes, and the count is made again when somebody goes AFK or comes back (`<titan/afk>`).
- Built by `game/scripts/compile-umc.sh` (setup.sh on the server, the `game` CI job). The archive's
  copies in `plugins/disabled` are no longer used.
- Wording: Titan's `ultimate-mapchooser.phrases.txt`; `titan-chattag` swaps the `[UMC]` and `[SM]` tags.
