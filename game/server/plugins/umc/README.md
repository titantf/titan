# Ultimate Mapchooser (vendored)

The map vote, nominate and rtv of the x1000 Hub (`TITAN_HUB_PLUGINS` with `umc-core`).

- Source: [Steell/Ultimate-Mapchooser](https://github.com/Steell/Ultimate-Mapchooser) at `3e42e29d`
  (11 Feb 2023, version 3.8.2), GPL-3.0 (`LICENSE.txt`). Only the ten plugins the Hub loads and the
  four includes they need are kept.
- Changes from upstream: `UMC_DEBUG 0` in `include/umc-core.inc` (titantf/titan#827). The old
  archive builds (3.4.6-dev) had it on and wrote 5 to 30 MB of `DEBUG` lines a day to `UMC_<date>.log`.
- `umc-rockthevote.sp` counts only active players (titantf/titan#1408): AFK players are neither in the number
  needed nor in the votes, and the count is made again when somebody goes AFK or comes back (`<titan/afk>`).
- `umc-rockthevote.sp` waits while a NativeVotes vote is open (titantf/titan#3124): upstream sees only SourceMod's own votes,
  and the map change after a won vote threw the open one away.
- `umc-rockthevote.sp` goes to the map vote's winner while `titan-mapfetch` still downloads it (titantf/titan#4036): upstream
  takes `sm_nextmap`, which is the map before it until the download is done.
- `umc-rockthevote.sp` starts a new vote after a vote extended the map (titantf/titan#4795): upstream changes at once to the
  next map from before.
- `umc-core.sp` reads a map's own `"weight"` from the map cycle (titantf/titan#110): `"zm_manor" { "weight" "3" }`
  comes up three times as often as a map without one. Upstream needs its `umc-weight` plugin for that.
- Workshop maps (titantf/titan#2299): `include/umc_workshop.inc` turns the map list's `workshop_<id>` into the game's
  `workshop/<id>`, and the running `workshop/<name>.ugc<id>` back. Upstream drops every Workshop map from the vote.
- One vote no longer stops the server for one to two seconds (titantf/titan#2504): `include/umc_pass.inc` copies the map
  list once per pass, not once per map, and a whole vote makes 4 copies, not 2 per group and map (titantf/titan#2834). `UMC_<date>.log` has "The server took N ms to put the vote together" per vote.
- The nomination menu and the admin menu copy the map list a few times per menu (titantf/titan#5833). Upstream copies it
  twice for each map of the group, and the server stood still for 100 to 175 ms. `UMC_<date>.log` has "The server took N ms to put
  the list of N maps together" per menu.
- `!nominate` shows the maps at once when only one map group has a map that the player can nominate (titantf/titan#7083).
  `include/umc_groups.inc` works it out each time the menu opens, `tests/test-umc-groups.sp` tests it. Upstream first shows a
  menu with that one group.
- A menu row shows the map's name from the list (titantf/titan#5833). Upstream asks the game for the name of each row. For a map
  that is not on the disk the game looks through all of its maps, and can answer with another map of a similar name.
- Maps that are not on the server's disk can be voted, nominated and picked (titantf/titan#2544): `titan-mapfetch`
  downloads the winner. Upstream drops them.
- A part of a map's name is enough to nominate it (titantf/titan#7047): `include/umc_search.inc` looks in the list's names and the
  `"display"` names of Workshop maps, so `!nominate tf2ware` finds `workshop_3413262999`. Several maps: the player gets their names.
  Upstream takes only the full name from the list.
- Christmas maps are in the vote and the nominations only in the Christmas season (titantf/titan#6997): `include/umc_season.inc` takes
  them out of the list in `umc-endvote.sp`, `umc-rockthevote.sp` and `umc-nominate.sp`. Staff can still pick one.
- What staff do with the map category of the admin menu and the `sm_` map commands goes to the staff log with `LogAction`
  (titantf/titan#2661), and the menu says when nothing changed and why (titantf/titan#2662). Upstream only writes its own log.
- `umc-core.sp` keeps more than one nomination of a player on a server with a high boost level (titantf/titan#6311):
  `titan_extra_nominations`, set by titan-server, says how many more. The oldest one goes when a player has them all. Upstream keeps one.
- `umc-core.sp` marks the map with the pet stadium of the day (titantf/titan#6994): `titan_stadium_today`, set by pets_tf2.
- A runoff or tiered vote that is cancelled before its second round stops without an error (titantf/titan#6645). Upstream cleans the
  vote up twice, which is a script error every second until the map ends. The retry of a vote and "Back" in the admin menu
  close what they opened (titantf/titan#6646).
- Built by `game/scripts/compile-umc.sh` (setup.sh on the server, the `game` CI job, and each plugin release since
  titantf/titan#3341: a changed file reaches the server like Titan's own plugins). The archive's
  copies in `plugins/disabled` are no longer used.
- Wording: Titan's `ultimate-mapchooser.phrases.txt`; `titan-chattag` swaps the `[UMC]` and `[SM]` tags.
