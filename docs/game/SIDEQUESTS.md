# Team Contracts (#865, #670, #941, #1084, #1085, #1086, #1087, #1088, #1089, #1090, #1091, #1092, #1094, #1180, #1181, #1182, #1183, #1184, #1185, #1186, #1187, #1290, #1251, #1588, #1370)

One system of team goals, run by the `titan-missions` plugin (#1251). A contract is either a
**goal contract** (id `goal`, `titan-missions/run.sp`: the first team to reach a goal from the
law pool wins, formerly a team mission) or one of the kinds below (`titan-missions/sidequest-*.sp`,
ported from Renown's `sidequest_*.inc` and formerly called side quests; the file, convar and table
names still say so, and this page calls one run of a kind a quest). One contract runs at a time on
a server. They share the draw, the run key, the API events, the reward table, the history, the
chat texts and the side panel (`panel.sp`). Races, target elimination, the quiz and the quick tasks
are kinds too (#1588, #1370): no other random event has its own start, prize or text. A failed contract only costs the reward: it never changes the round or
the match.

## Kinds

| Kind | Goal | Won when | Failed when |
|---|---|---|---|
| `escort` | Walk the Civilian to the marker on the enemy side and keep it alive | it reaches the marker | it dies, or the clock runs out |
| `protect` | Keep 2 friendly Engineers (3 from 12 players) alive | the clock runs out with all standing | one dies |
| `defend` | Keep the enemy off the marked spot | the clock runs out with the spot above 0% | it drains to 0% (fast with enemies on it and nobody guarding, slowly while empty) |
| `destroy` | Kill N of the enemy team's most played class (4, scaled by players, 1 to 20) | N kills | the clock runs out |
| `capture` | Capture the marked control point (#1277) | 100% captured, as on a TF2 control point: one player takes 25 s, more capture faster (1.5x with two, 1.83x with three, ... up to eight; a Scout counts twice), paused while contested, reverted by the enemy standing on it alone, slowly reverting (100% in 90 s) while empty | the clock runs out |
| `extract` | Get every living teammate into the extraction point at once (90 s clock) | all living humans of the team stand in it together | the clock runs out |
| `line` | Let no enemy over the marked line (60 s clock) | the clock runs out with fewer crossings than allowed | the allowed crossings are used up (3, 1 on MvM) |
| `crits` | Kill N enemies inside a 30 s crit window (3, one more for every enemy past the first, 1 to 20) | N kills inside the window | the window closes first |
| `noupgrades` | MvM only: win the next wave without buying at the upgrade station | the wave is won with no purchase | a defender buys an upgrade or a canteen charge, or the wave is lost |
| `giant` | MvM only: kill the marked giant robot before it reaches the hatch (#1086) | it dies | it gets within 600 units of the bomb hatch, leaves the game, or the clock runs out (120 s) |
| `money` | MvM only: pick up every credit pack the robots drop (#1087) | the clock (90 s) or the wave ends with no pack lost and at least 3 dropped | a pack expires on the ground, or fewer than 3 dropped |
| `buster` | MvM only: kill the Sentry Buster before it detonates (#1088) | a defender deals its killing hit | it detonates, leaves the game, or the clock runs out (45 s) |
| `medic` | Revive the downed friendly Medic at its marker, then keep it alive for 45 seconds (#1184) | it lives 45 s after the revive | the clock (90 s) runs out before the revive, or it dies again |
| `nest` | MvM only: find the robot Engineer's hidden nest and destroy its teleporter (#1181) | the teleporter is destroyed | the clock (90 s) runs out (a giant robot comes out of the nest), or the wave ends first |
| `hotzone` | Race: hold the hot zone longer than the other team (90 s clock) | the clock runs out and one team held it longer | the clock runs out on a tie or with no score |
| `crate` | Race: hold the dropped crate's zone alone for 20 seconds before the other team (120 s clock) | a team reaches 20 s held | the clock runs out first |
| `wanted` | Race: the top fragger of both teams is WANTED; kill them if they are the enemy's, keep them alive if they are yours (120 s clock) | an enemy kills the WANTED player (the killer's team wins), or they live to the end (their team wins) | the WANTED player leaves and nobody is left to carry the bounty |
| `king` | Race: one random player of each team is King and glows; kill the other King first (180 s clock) | an enemy kills the other team's King | the clock runs out with both Kings standing, or a team has nobody left to crown |
| `wager` | Race: Merasmus calls melee kills, headshots or airshots; more such kills of the enemy (120 s clock) | the clock runs out and one team has more | the clock runs out on a tie or with no score |
| `pumpkin` | Race: stock pumpkin bombs appear on both sides; destroy them: 1 point a pumpkin, 1 more for each enemy its blast kills (120 s clock) | the clock runs out and one team has more points | the clock runs out on a tie or with no score |
| `goldrush` | Race: grab more Australium bars than the other team (60 s clock) | the clock runs out and one team has more bars | the clock runs out on a tie or with no bar |
| `ducks` | Race: catch more bonus ducks than the other team (90 s clock) | the last duck is caught, a team leads by more than the ducks left, or the clock runs out, with one team ahead | it ends on a tie or with no duck |
| `heist` | Race: bring the neutral briefcase from the middle to your spawn exit (120 s clock) | a carrier reaches the own drop-off or own spawn room; at the clock, the team that carried it longer | the clock runs out on a tie or with no carry |
| `cart` | Race: push the neutral cart to your side's goal (150 s clock) | the cart reaches a team's goal; at the clock, the team on whose side it stands | the clock runs out with the cart at the start |
| `defuse` | Stand in the bomb's zone to fill the defuse bar (#1180; MvM: only during a wave, the bomb lies by a robot) | the bar is full (15 s alone, 1 s more for every human past four, at most 25 s; 1.5x with two, 2x with three or more) | the clock runs out (60 s) and the bomb goes off (no damage) |
| `tank` | MvM only: destroy the small rogue Tank before it drives its route to the supply cache (#1182) | its health hits 0 | it reaches the cache, or the clock runs out (90 s) |
| `sniper` | MvM only: kill the elite robot Sniper held in a nest over the hatch (#1183) | a defender kills it | the clock runs out (60 s), it dies another way, or it leaves the game |
| `supply` | Carry the briefcase to the drop zone (#1185; never on CTF maps; MvM: only during a wave) | a quest team player carries it into the drop zone | it lies on the ground 20 s after a drop, or the clock runs out (90 s) |
| `laststand` | Keep the marked teammate alive (#1187) | the clock runs out (60 s), or on MvM the wave is won, with them alive | they die, or no teammate is left to mark |
| `fort` | Defend the Fort (#1290, not on Machine Attacks #7009): keep your fort, a power core, standing. Starts at the start of setup (a round's, or between MvM waves); no damage and no clock until setup ends | the clock runs out (300 s after setup) or the round is won, or on MvM the wave is won, with it standing | it falls, or on MvM the wave is lost |
| `target` | Kill the other team's target (#1588; 180 s clock) | an enemy kills it: that team wins | the clock runs out, or a team has nobody left to be the target |
| `quiz` | Answer a question from OpenTDB in the menu (#1588; 45 s clock) | the first right answer wins it for that player's team; with one team, everyone who is right in time is paid (#1663) | the clock runs out, or everybody answered and nobody was right |
| `typeword` | Type the five words in chat (#1370; every quick kind has a 60 s clock) | the first player to do it wins it for their team; with one team, everyone who does it in time is paid (#1663) | the clock runs out |
| `math`, `mathlong` | Answer a sum of two or three numbers in chat | the same | the same |
| `reverse` | Type the word backwards in chat (#180) | the same | the same |
| `class`, `taunt` | Switch to the named class; taunt | the same | the same |
| `build` | Build a building (any, or the named one) | the same | the same |
| `killtype` | Get a kill of the called type | the same | the same |
| `pack` | Pick up a health or ammo pack | the same | the same |
| `memory` | Remember the order of four classes, then pick it in the menu | the first right answer | the clock runs out, or everybody answered and nobody was right |
| `seen`, `unseen` | Remember seven words, then pick the one that was (or was not) there | the same | the same |
| `sentence` | Pick the sentence with the word in it | the same | the same |
| `simon` | Titan.TF says (#1245, #215; both teams together, 50 s clock): follow the six calls, see [SIDEQUESTS-KINDS.md](SIDEQUESTS-KINDS.md) | a player is still in after the last call; each of them is paid | everyone is out |

- Extract (#1084): the point is a free nav spot about 1100 units from the team (of 10 candidates,
  the one whose nearest teammate is closest to that trip), like Renown's extraction. Only living
  humans count; dead teammates do not hold the quest up.
- Line (#1085): a line across the route from the enemy's side to the quest team's side (MvM:
  from the robots' spawn to the hatch), at the walkway's narrowest point between 30% and 75% of
  the way from the enemy, never in a spawn room or on an objective. It reaches to the walls (at
  most 640 units each way) and is drawn as two beams in the team's colour, white for a moment
  after a crossing. Every living enemy (bots and robots too, tanks on MvM) that walks over it
  from the enemy's side is one crossing; a teleport or respawn is not.

- Crit window (#1089): every living player of the quest team gets TF2's own boost for the
  window, again after a respawn inside it: the crit canteen glow (full crits) on MvM, the Buff
  Banner's mini-crits on PvP (`titan_sidequests_crits_cond`). Kills of any enemy (bots and
  robots too) by the team count. The boost is taken back at the window's end, on round end
  and on map change. It has weight 0 by default: full or mini
  crits on one team tilt a PvP fight, so a server turns it on with `crits=100` in
  `titan_sidequests_weights`.
- No upgrades round (#1090): MvM only, and it starts only between waves, before the next wave,
  so nobody is caught mid-purchase (on PvP `sm_forcecontract noupgrades` answers "MvM only" and
  the server log has the skip). A purchase is a defender's credits going down after the
  `MVM_Upgrade` key values command; refunds and respecs give credits back and are fine, and
  credits picked up count as usual. It runs for one wave, not on a clock (the HUD shows
  `ONE WAVE`); `titan_sidequests_noupgrades_seconds` (30 minutes) is only the longest run. Every
  defender who played the wave is a contributor, and the reward follows its
  difficulty (see "Contributors and reward"). A mission that starts over in the setup calls it off (#5175).
- Revive the Medic (#1184): MvM and PvP, only while `titan-revives` (#901) is loaded and its
  markers run on the map. A friendly Medic (a fake client like the Engineers, 400 + 50 a
  teammate, up to 1200 health) appears at a free spot near the team and goes down at once; a
  second later `titan-revives` gives it a revive marker (`TitanRevives_AddMarker`), healed the
  usual way. Until then TF2's respawn waves do not bring it back. Once revived it stands where
  it fell, with full health, and the 45 seconds start (the clock is replaced, the HUD shows the
  new one). Teammates who healed the marker or stood near the Medic are contributors. A death
  after the revive fails the quest even when TF2 respawns the Medic at once.
- Destroy the nest (#1181): MvM only, during a running wave. A robot Engineer (a fake client on
  the robots' team, robot model) stands at a nest with a teleporter and a level 2 sentry, at
  the most hidden of 6 nav spots 900 units or more from every defender (one no defender can
  see, else the one farthest from them). The teleporter has 500 health, 125 more a defender
  past the first, up to 1500. The marker shows the teleporter. When the clock runs out the
  teleporter goes and one living robot (Scout, Soldier, Pyro, Demoman or Heavy) comes out of
  the nest as a giant with TF2's stock giant health and model. Whoever destroys or helps
  destroy the teleporter, or fights near the nest, is a contributor.
- The nest never touches the wave: its Engineer is not a wave robot, so the side quests' own
  robot counts (last robots, the giant and buster picks) skip it, and a lethal hit kicks it
  with an explosion instead of killing it, so TF2 never takes it off the wave bar. The killer
  still counts as a contributor. If the wave ends (won or lost) with the teleporter standing
  the quest fails without a giant, and the end of the quest always removes the Engineer, the
  teleporter and the sentry.

- The quest is given to one team (RED or BLU in turn; the defenders on MvM and other one-team
  modes). Progress is shared by that team. On PvP every kind is a race instead (below, #1274).
- Spots come from the map's nav mesh through `include/titan/spots.inc`: never in a spawn room,
  never on the map's own objectives. A kind the map cannot host (no free spot, no route, no
  enemy players, no free slots for the NPCs) is skipped.
- The director never picks the same kind twice in a row.
- The Civilian and the Engineers are fake clients on the quest team, with a glow and extra
  health (escort: 300 + 75 a teammate, up to 1500; protect: 400 + 50 a teammate, up to 1200).
  They leave when the quest ends. The Civilian walks a nav mesh path (VScript
  `GetNavAreasFromBuildPath`) while a teammate is within 350 units, and only then.
- Escort uses the real Civilian fitted to the Engineer's bones, so he walks, falls and dies like a
  merc (`models/player/civilian/civilian_engineer.mdl`, made by `scripts/game/fitted_models.py`, on the
  server from `setup-golden.sh`; his materials are in `materials/models/player/civilian_vip`, #1591).
  The mesh in the content pack has no animations: a model like that is refused with an error.
  Others than players with the pack download it when they join (21 files, 12 MB), so he comes on
  1 map in 4 with 4 times the weight (#1690). Escort is skipped on the other maps, and while
  `titan_sidequests_civilian_model` does not exist on the server: stock TF2 ships no Civilian
  player model, and an Engineer stand-in is not allowed.

- Defuse (#1180): TF2's MvM bomb prop on a free nav spot with the zone ring, a `Bomb: 40%
  defused` marker and a beep that speeds up in the last 10 s; its fuse (the clock left) is on
  the boss bar. Any enemy in the zone pauses the bar, an empty zone lets it slip back at half
  speed. On PvP the enemy team is told in chat to guard it.
- Rogue Tank (#1182): a small stock Tank model (a prop, not a wave Tank: no bomb, no credits, no
  Tank stats, the wave goes on) waits 3 s, then drives a 1200+ unit nav route to a marked
  supply cache, arriving after about 75% of the clock and shoving players out of its way. Its
  health (4000, 1500 more for every defender past the first, at most 12000) is on the boss bar;
  only the quest team's damage counts. Players who damage it, or kill a robot within 600 units
  of it, are contributors.
- Sniper nest (#1183): a living robot Sniper (not a giant, not the bomb carrier) is moved to a
  high nav spot with a clear view of the hatch and held there (it still aims and shoots). It
  gets 1200 HP plus 150 for every defender (at most 3000), an outline, a marker and the boss
  bar; with no robot Sniper alive the quest waits up to 30 s for the next one. Its own health
  and movement come back when the quest ends. Defenders who damage it, kill it or assist are
  contributors.
- Supply run (#1185): TF2's intel briefcase in the team's colour, outlined, lies on a free nav
  spot on the quest team's side; the drop zone ring is at least 1200 units away (white while the
  case is down). A living teammate takes it by walking over it and wears it on their back; the
  carrier gets TF2's outline and a `Supply carrier` marker every player sees (on MvM the robots
  are pointed at them every 2 s). Death, leaving or a team change drops it; nobody picking it up
  within 20 s fails the quest. Boss bar: the carrier's health, the ground timer while dropped,
  else the clock. Carriers, teammates within 600 units and kills near the case contribute. A map
  with an `item_teamflag` (CTF, SD, PD) or a `ctf_` name never gets it.
- Last stand (#1187): one living teammate outside the spawn room who is not AFK and moved in the
  last 30 s is marked with a glow, a marker and a center message; a new one is picked if they
  leave, change team or go AFK. Teammates within 600 units count as contributors, and their health is on the
  boss bar.

## Races (#941)

`hotzone`, `crate`, `wanted`, `king`, `wager`, `pumpkin`, `goldrush`, `ducks`, `heist` and
`cart` (#941, #1186) go to RED and BLU at once, and each team keeps its own score. They run
only with two teams and humans on both: never on MvM or other one-team modes, and never where
`titan_sidequests_blocked` lists the map or mode (that also stops `sm_sidequest` from starting
one). On PvP every other kind is raced too (next section); on one-team modes it stays a
one-team quest.

- Hot zone (item 6, king of the hill): a temporary hill at a free nav spot fair to both teams
  (`spots.inc`), a ring on the ground and a marker. The team standing in it alone scores its
  time; contested or empty time counts for nobody. When the clock runs out the team that held
  it longer, in whole seconds, wins.
- Crate drop (item 1): a stock TF2 crate (`models/props_2fort/miningcrate001.mdl`, else the
  gift box `models/items/tf_gift.mdl`) falls onto a fair nav spot with a gold outline and a
  ring. Each team's hold grows while it stands there alone, stays while contested or held by
  the other team, and slips back at half speed while the zone is empty. The first team to 20 s
  wins; the clock running out first fails the race. The crate is not solid and is removed at
  the end, on round end, on map change and when the plugin unloads.
- Wanted (item 2): the human with the most frags (RED or BLU, a tie picked at random) gets a
  bounty, a glowing outline and a marker. An enemy who kills them wins it for their team; if
  they are still unkilled when the clock runs out their own team wins. A suicide or fall keeps
  the bounty on them; if they leave or change team it moves to the next top fragger. Paid: the
  killer and the assister, or the WANTED player and teammates guarding them.
- King's guard (item 10): one random living human per team, never an AFK one, is King, with an outline and a
  marker with their health. The first team to kill the other King wins. A King who dies any
  other way (fall, suicide, own team) or leaves is replaced at once. Paid: the killer and the
  assister, and the King and teammates guarding them while alive.
- Merasmus' wager (item 8): no NPC; Merasmus "calls" one challenge in chat: melee kills,
  headshots (rifles, Huntsman, Ambassador) or airshots (a projectile kill of an airborne
  enemy). Each such kill scores 1 for the killer's team; more when the clock runs out wins.
- Pumpkin harvest (item 9): 6 stock pumpkin bombs (`tf_pumpkin_bomb`, one more for every 3
  players, at most 12) appear at free nav spots, half on each side, and are topped up every
  10 s. Destroying (harvesting) a pumpkin scores 1 for the team of the player who set it off
  (the last player to hit it; bots count for their team, only humans are paid), and each
  enemy its blast kills is 1 more (#1306). The HUD shows both teams' points and pumpkins
  destroyed, redrawn at once on every harvest; the server log has a "Team contract pumpkin:"
  line for each. More points when the clock runs out wins; a tie fails. Pumpkins left are
  removed (not set off, so not scored) at the end, on round end, on map change and when the
  plugin unloads.
- Kill races ignore Dead Ringer feign deaths and our own NPCs. Outlines are taken off at every
  end.
- Gold rush (item 4): Australium bars (TF2's gold ingot `models/props_mining/ingot001.mdl`:
  there is no stock Australium bar model; else the gift box) lie at free nav spots fair to
  both teams, turning, with a gold outline and a marker each. A player who walks over one
  takes it for the team; it comes back at a new spot 3 s later. 3 bars with few players, one
  more for every 4 humans, at most 8. More bars when the clock runs out wins.
- Duck hunt (item 5): bonus ducks (the stock bonus duck model, else `models/items/target_duck.mdl`)
  are scattered the same way: 4, one more for every 3 humans, at most 8. Taken ducks do not
  come back; a duck nobody takes hops to a new spot every 20 s with a quack. It ends when the
  last duck is caught, when a team leads by more than the ducks left, or at the clock.
- Intel heist (item 7): a neutral briefcase (`models/flag/briefcase.mdl`, a plain prop, not a
  flag entity: the map's own flags are untouched) at a fair spot. Each team's drop-off is the
  free nav spot on its side nearest its spawn (at least 1024 units from the middle). A player
  who walks over the case carries it on the back and glows for everyone; ubercharged, bonked
  and cloaked players cannot take it and drop it if they become so, as does a carrier who
  dies, leaves, changes team, teleports or enters another team's spawn room. A dropped case
  lies on the ground below (anyone may take it after 1 s) and goes back to the middle after
  20 s, or at once over a pit, a hurt trigger or a spawn room. The own drop-off or own spawn
  room wins at once; at the clock the team that carried it longer wins.
- Cart race (item 3): not a real payload (no `team_train_watcher` or path entities, so the
  map's carts and round logic are untouched). The stock bomb cart (`models/props_trainyard/bomb_cart.mdl`)
  is a non-solid prop with a gold outline at a fair spot, moved by the plugin along nav mesh
  paths to a goal on each side about 1600 units away (paths through a spawn room are refused).
  RED players near it alone (200 units) push it toward RED's goal, BLU toward BLU's, at 1,
  1.5 or 1.83 times the speed for 1, 2 or 3+ pushers; contested or empty it stands, never
  rolling back. One pusher takes 40 s from the start to either goal, so both sides are equal
  in time. Reaching the own goal wins; at the clock the team on whose side it stands wins.
- Every race prop is removed at the end, on round end, on map change and when the plugin
  unloads; at most 8 pickups (16 entities with their outlines) are out, and none is made when
  the server is short of edicts.
- The winning team's contributors are paid as for any quest. A tie (equal whole seconds, items
  or percent) or no score fails the race: nobody is paid.
- The run is recorded with team `both` while it runs (the Team tab of the contracts page shows "RED vs
  BLU") and with the winning team once won; a failed race stays `both`.
- The ring is red or blue for the team holding it alone, white while contested, gold while
  empty.

## Target elimination, the quiz and the quick tasks (#1588, #1370)

These were events of their own (`titan-minigames`, now retired, and the quick challenges of
`titan-challenges`), with their own commands, texts and prizes. They are kinds like any other now.

- Target elimination (`sidequest-target.sp`): one random human a team is the target, with an
  outline and a marker. The killer and the assister are paid. A suicide or a fall changes nothing;
  a target who leaves or changes team is replaced by a teammate. It needs humans on both teams.
- Quiz (`sidequest-quiz.sp`): questions come from OpenTDB, ten at a time, and it starts only when
  one is ready. 5 s to get ready, then a menu for everyone on RED and BLU (`sidequest-ask.sp`).
- Quick tasks (`sidequest-quick.sp`): 5 s to get ready, for the memory kinds 10 s to remember, then
  the task. The words are in `sidequest-quick-words.sp`, the draw of a task in
  `sidequest-quick-types.sp`.
- The quiz and the quick tasks also run with one team, on MvM or when only RED or BLU has humans
  (`sidequest-coop.sp`, #1663). Nobody has to be first: the panel reads "Answer the quiz question
  right before time runs out" and "2 of 5 right". It ends when the whole team did it, the clock
  runs out or the round or wave ends; everyone who did it is paid, and it fails only when nobody did.
  A trick kill is then any kill or a melee kill, so every class can do it.
- The old events `minigames.target.win` and `challenges.quick.win` are sent by no plugin any more,
  so nothing is paid twice. The API still takes them from a server with an older plugin.

## PvP: every quest is a race (#1274)

On PvP with humans on both teams the one-team kinds run as a RED vs BLU race too
(`sidequest-duel.sp`, `sidequest-duel-tick.sp`, pure rules in `sidequest-rules-duel.sp`). The
first team to finish wins the reward and the other team fails; a team that loses its own
objective (Civilian, Engineers, Medic, marked player) loses the race. Boss quests (`tank`) stay
co-op and pay every helper of both teams; the MvM-only kinds and MvM itself are unchanged.

- capture / extract: one zone for both; each team has its own control point percent (the
  other team alone on it reverts yours), and extract is won by the team with all its living
  players in it and no enemy there. Defend shows one control point, on RED's spot.
- defend: each team has its own spot to keep enemies out of; the first spot to fall loses.
- destroy / crits: kills of the other team's marked class (destroy) or any kill during the crit
  window (crits, both teams boosted); the first team to the goal wins.
- line: one line, crossed the other way by each team; each player scores once per life.
- protect / escort: a `RED` and a `BLU` Engineer (or Civilian, walking the same path in opposite
  directions); the team whose NPC survives, or arrives first, wins.
- medic: a downed Medic on each side; revive yours first. defuse: the first team to defuse the
  bomb wins, an enemy in your zone pauses yours. supply: one case for both teams; out of reach, it goes back.
- laststand: one marked player per team; the team whose player dies first loses.
- fort: each team defends its own fort on its side of the map and attacks the other one; the
  first fort to fall loses, else the one with more health left when the clock runs out wins.
- The goal starts with `Both teams:`, the progress shows both scores, markers carry the team
  name, and the boss bar shows the leading team's progress.
- `sm_forcecontract <kind>` with no team starts the race; naming `red` or `blue` on PvP keeps
  the old one-team quest for that team.
- Protect, escort and medic races need two free player slots and NPC slots (one NPC a team);
  with only one free the quest runs for one team instead.

## AFK players (#1957)

AFK is the shared state of `titan/afk.inc` (`TitanAfk_Is`), the one that puts `AFK | ` on a name.
The rules are in `titan-missions/sidequest-afk.sp` and `sidequest-afk-rules.sp`.

- No contract gives an AFK player a role: King, target, WANTED player, marked player of a last
  stand, briefcase carrier (supply run and intel heist). Players with input in the last 30 s go
  first; a last stand never marks anyone else.
- A King, target, WANTED player or marked player who goes AFK hands the role to a teammate, and a
  carrier drops the briefcase. Not within 10 s of taking damage, so nobody goes AFK to dodge a
  loss. With no teammate to take it, the role stays where it is.
- A team with only AFK players counts as having no players. A contract that needs it does not
  start, and a running one is called off: nobody is paid and it is a loss for nobody. A race needs
  both teams; a co-op contract and a goal contract stop only when every player is AFK.
- AFK players do not count toward the players a contract needs, and nobody waits for their answer
  or for them to reach the extraction point. A goal contract's goal skips them and spectators (`afkHumans`).

## Contributors and reward

A player of the quest team contributes by being near the quest (escorting, guarding the
Engineers, standing in the zone or the extraction point, within 600 units of the line) or by a kill or assist on the quest's targets. On a win every
contributor still on the team gets the reward of the contract's difficulty, paid by the API
(`teamcontracts.complete`): base XP (boosted like any other XP) and a chance of one random item.
Easy 500 XP and 10 percent, normal 1,000 XP and 25 percent, hard 2,000 XP and 50 percent, epic
3,500 XP and always an item. A goal contract is epic. The table and each kind's difficulty are in
`packages/game-contract/src/domains/quests-law-team-contracts.ts`; no convar changes them. The API
pays a player at most 4 of the kinds below an hour, and one goal contract a server every 30
minutes. A win also counts for the "win a team contract" objectives. Bots and the quest's own NPCs never count. In a race both teams' players contribute by
standing in the zone, taking a pickup, carrying the briefcase or staying within 600 units of
their carrier, pushing the cart, or by the kills and guarding above, and only the winning
team's contributors are paid. Who drops out and is back before the end still counts, in Slender Fortress too (#3340).

## Settings (`cfg/sourcemod/titan-missions.cfg`)

| Convar | Default | What |
|---|---|---|
| `titan_sidequests` | `1` | Team contracts on this server, goal contracts too (0 also blocks `sm_forcecontract`). |
| `titan_sidequests_random` | `1` | 1: random draws during a match (#670). 0: only by staff command. |
| `titan_sidequests_interval` | `600` | Seconds between two random draws (also the gap after a quest ends). |
| `titan_sidequests_chance` | `50` | Percent chance a draw starts a contract. |
| `titan_missions_interval` | `2400` | Seconds from the end of a goal contract until the next one is due. |
| `titan_missions_chance` | `40` | Percent chance that a draw takes the goal contract once one is due; else a kind below. |
| `titan_missions_min_players` | `6` | Humans on the server who are not AFK needed for a goal contract. |
| `titan_sidequests_min_players` | `2` | Humans on RED or BLU who are not AFK needed for a random quest. |
| `titan_sidequests_weights` | empty | How often each kind is drawn, as `quiz=200,math=0` (0 to 1000; 0 turns a kind off). A kind not named keeps its default: 100, each quick task 25, `crits` 0. The MvM kinds never start off MvM. Replaces `titan_sidequests_kinds` (#1588). |
| `titan_sidequests_blocked` | fun modes | Mode names (a part of the name) and map prefixes (ending in `_`) where the kinds below never run. |
| `titan_sidequests_seconds` | `240` | The quest clock (30 to 1800). |
| `titan_sidequests_<kind>_seconds` | `0` (`extract` 90, `line` 60, `crits` 30, `noupgrades` 1800, `giant` 120, `money` 90, `buster` 45, `medic` 90, `nest` 90, `hotzone` 90, `crate` 120, `wanted` 120, `king` 180, `wager` 120, `pumpkin` 120, `goldrush` 60, `ducks` 90, `heist` 120, `cart` 150, `defuse` 60, `tank` 90, `sniper` 60, `supply` 90, `laststand` 60, `fort` 300, `target` 180, `quiz` 45, `simon` 50) | A kind's own clock; 0 uses `titan_sidequests_seconds`. One for each kind but the quick tasks. |
| `titan_sidequests_quick_seconds` | `60` | The clock of every quick task. |
| `titan_sidequests_line_crossings` | `0` | Enemy crossings that fail hold the line; 0 means 3, and 1 on MvM. |
| `titan_sidequests_crits_cond` | `0` | The crit window's boost: 1 crits, 2 mini-crits, 0 crits on MvM and mini-crits on PvP. |
| `titan_sidequests_npc_damage_cap` | `4` | Most damage the Civilian or an Engineer takes in one second, in percent of its max health (at least 15 HP); 0 turns the cap off (#1091). |
| `titan_sidequests_npc_hit_cap` | `10` | Most damage one hit does to the Civilian or an Engineer, in percent of its max health (at least 15 HP); 0 turns the cap off (#1091). |
| `titan_sidequests_bots` | `50` | PvP: percent of each team's bots that help with the running contract; 0 none ([contract bots](SIDEQUESTS-BOTS.md), #1960). |
| `titan_sidequests_bots_kinds` | `escort,protect,defend,destroy,capture,extract,line,crits,medic,hotzone,crate,wanted,king,wager,pumpkin,goldrush,ducks,heist,cart,defuse,supply,laststand,fort,target` | PvP: the contracts that bots help with, ids with commas between them, or `all`; a kind goes in when its server test passed (#1960). |
| `titan_sidequests_markers` | `1` | Annotations and the zone ring (0 hides them). |
| `titan_sidequests_last_robots` | `3` | MvM, not on Machine Attacks: mark the last N robots of a wave (0 off, up to 8, #1094). |
| `titan_sidequests_fort_damage` | `0` | The fort's damage factor (#1290): its health is multiplied by it. 0: 11 on x1000 servers (`tf2x1000_enabled`), times the robots' damage multiplier on MvM, else 1. |
| `titan_sidequests_fort_hit_cap` | `2` | Most damage one hit does to a fort, in percent of its max health; 0 turns the cap off (#1091). |
| `titan_sidequests_fort_damage_cap` | `5` | Most damage a fort takes in one second, in percent of its max health; 0 turns the cap off. |
| `titan_sidequests_civilian_model` | `models/player/civilian/civilian_engineer.mdl` | The escorted Civilian's model; checked at each map start. |

A random draw also waits for: no contract running, the round running (no waiting for
players, no setup time), and the map and mode not blocked. On MvM between waves a draw can only
start the no upgrades round.

## Command

`sm_forcecontract <escort|protect|defend|destroy|capture|extract|line|crits|noupgrades|giant|money|buster|medic|nest|hotzone|crate|wanted|king|wager|pumpkin|goldrush|ducks|heist|cart|defuse|tank|sniper|supply|laststand|fort|target|quiz|typeword|math|mathlong|class|taunt|build|killtype|pack|memory|seen|unseen|sentence|reverse|simon|goal|random|stop|menu> [red|blue]` (staff, `b`; #1251).
`sm_sidequest` is its old name and takes the same arguments. `goal [pool key]` starts a goal
contract and `stop` ends one, both only for staff who may use `sm_startmission`;
`sm_startmission` and `sm_setmission` stay. A forced start and a stop are written to the SourceMod admin log (`LogAction`); a win
logs `Team contract <id> won, paying <xp> XP each ...` (a goal contract `Team contract goal won by <team>, paying ...`) and each reward the API grants logs
`Team contract reward paid: <player> got <xp> XP and <item> (<id>)`.
Starts that kind now for the named team (ignored on one-team modes and for races; on PvP no
team starts a race for both, #1274), or a random kind the map can host, or stops the running quest (no reward).
A contract staff started is a test (#1639): the win gives no reward and no objective progress, the
API gets it as failed without contributors, the log says `won as a staff test, paying nothing`, and
an MvM run with one is not ranked. `menu` (also `sm_admin` > Test > Team Contracts) lists the kinds
that can start on this map now, the goal contracts and the stop.
Without arguments it prints the usage and the running quest. It answers why a kind cannot
start ("no free spot on this map", "it needs two player teams, MvM has one", "MvM only: ...", ...), and the server log records it.

`sm_forcecontract goto [player]` is a staff test helper: it moves you (or the named living players)
onto a ring around the running quest's spot (the zone, the Civilian or first Engineer, the
revived Medic, the marked giant or Sentry Buster, the bomb, the Tank's cache, the supply drop
zone). It does nothing for the other kinds. It is logged, and it is how the live proof runs
reach a zone fast.

## What players see

- Chat at the start: `RED TEAM CONTRACT: <goal>. 4:00 on the clock. Reward: 500 XP + item chance. Follow the marker.` with a
  sound, to every player who has mission notices on. When both teams play for it the name is
  `TEAM CONTRACT` in gold and the goal starts with `Both teams:`.
- Side panel (for players with the stats panel on): one layout for every contract, the goal
  contract's (`panel.sp`, `panel-pure.sp`, #1588), with an empty line between objective, goal and
  progress. The reward is not in it (#6868): the start message says it. A text too long for one
  block of the panel (246 bytes) loses the player count, then the end of the
  objective, never an empty line. There is no text in the centre of the screen (#1251). The
  progress is the status (`Spot 84 percent, under attack`, `Engineers 2/2, lowest 310/500 HP`,
  `2/4 Heavies destroyed`, `RED 12 s / BLU 7 s, RED holds it`); no upgrades round says
  `This wave` for the time:

  ```
  Team Contract
  1:12 left

  Both teams
  Hold the hot zone longer than the
  other team

  Goal: hold it longest (18 players)

  RED 12 s / BLU 7 s, RED holds it
  ```
- Boss bar (#1092): while the quest has something with health (the Civilian, the lowest
  Engineer, the defended spot, the marked giant or Sentry Buster) or a control point being
  captured (it fills up, with no low warning; #1277), every player of both teams sees it on TF2's own boss health bar
  at the top of the screen (the map's `monster_resource`, or one made when the map has none,
  server side only). TF2 has one bar: while a Tank, MONOCULUS, Horsemann or Merasmus is alive,
  or a Titan legend (#1082) shows its health there, the quest leaves the bar alone and keeps its
  panel lines. At 25% the quest team gets one chat warning with a sound. The bar goes away when
  the quest ends, on round end and on map change.
- Contracts both teams play for: the progress shows both scores; pickup races count items
  (`RED 5 / BLU 3, 4 bars out`) and the cart race percent of the way to a goal
  (`RED 40 percent / BLU 0 percent`: never a `%` sign, which TF2 reads as a key bind, #1283).
  The zone's marker shows both scores. At the end:
  `RED wins the TEAM CONTRACT (RED 12 s / BLU 7 s)! <styled name> earns the reward.` or
  `TEAM CONTRACT failed: it ended in a tie, RED 9 s / BLU 9 s. No reward this time.`
- Markers: TF2 annotations over the Civilian, each Engineer, the zone, the extraction point,
  the line, the targets and (no upgrades round) the upgrade stations, with their health or
  progress; a beam ring on the zone and the
  extraction point (red or blue, white while contested); the line as beams. Percent in a
  marker or the side panel is spelt `percent` (TF2 reads `%` there as a key bind, #1283).
- Point sounds (#1570, stock TF2 sounds, each listed in `sidequest-point-sound.sp`): a point plays TF2's
  hologram sounds when capturing starts, is contested or stops. A point that is captured, held or reached
  (escort, supply and heist too) plays TF2's capture sound instead of the usual end sound; the announcer
  adds a line, but not within 6 seconds of an event of the map's own objective.
- Zone looks (#1277, stock TF2 models and particles only, precached at map start, shown even
  with markers off): `capture` is a TF2 control point (`cap_point_base` and its hologram,
  neutral) with the quest team's teleporter swirl while it is being captured; `defend` the same
  point in the quest team's colour; `hotzone` the point in the holding team's colour (neutral
  while contested or empty); `extract` a portal (the MvM robot teleporter glow and MONOCULUS'
  vortex); `defuse` a bomb site (a smoke column and a pulsing ring around the bomb). The
  seasonal zombie horde opens the same way: a purple summoning circle under MONOCULUS' vortex.
  Annotations go only to players with mission progress on (the default), and none show while
  `titan_sidequests_markers` is 0.
- The Civilian and the Engineers spawn with 8 seconds of Uber (the server log says
  `team contract: the Civilian starts with 8 s of Uber`) and take at most
  `titan_sidequests_npc_hit_cap` percent of their health a hit and
  `titan_sidequests_npc_damage_cap` percent a second (#1091), so they stand for at least 30 seconds even under steady fire and one crit rocket cannot end
  the quest at once. Only the NPCs are capped; players and robots are not.
- They never start within 900 units of a living enemy (robots count) or in an enemy's line
  of sight. When the map has no such spot after 6 tries, escort or protect is skipped with
  that reason.
- The Civilian is 1.25 times normal size, like Renown's Courier, so it is easy to see and follow.
- MvM (#1094), not on Machine Attacks (#7009): the last robots of a wave get a marker with their distance, every 2 seconds.
- Chat at the end: `RED TEAM CONTRACT complete! <styled name>, <styled name> and 3 more earn the
  reward.` or `RED TEAM CONTRACT failed: the Civilian went down. No reward this time.` Each paid
  player also gets a private `You earned 500 XP from the Team Contract.`, and an
  item is named to the whole server.

## API

- `teamcontracts.start` (progress, server-scoped, #1251): records the run in `game_side_quest_runs` for the
  Team tab of the website's contracts page. A race is sent with team `both` (the page shows "RED vs BLU").
- `teamcontracts.complete` (value, server-scoped, #1251): closes it; on `won` pays the contributors and
  sends the notice `teamcontracts.rewarded`. A won race is sent with the winning team; a failed
  one with `both`. Paid from 3 s after the start, `giant` and `buster` 1 s; the plugin holds a faster win until then (#1990).
- `sidequests.start`, `sidequests.complete` and `missions.complete` are the old events: still
  accepted from a server with an older plugin.
- `GET /api/progression/team-contracts` (public): the runs not ended yet, with the server name,
  its connect target and the reward. The Team tab (`/contracts/team`) shows them as cards with a
  Join button, and under them every entry of the pool with what it pays.

Contract: `packages/game-contract/src/domains/quests-law-team-contracts.ts`
([reference](api/quests-law.md)). Server: `apps/server/src/services/game/quests-law/sidequests.ts`.

## MvM

The quest goes to the defenders (RED). Destroy counts robots of the most common robot class;
spots and routes avoid the robots' spawn and the bomb's path only as far as `spots.inc` does
(spawn rooms, objectives). The NPCs need free player slots next to the robots, so protect and
escort are skipped on a full server. Extract works as on PvP. Hold the line sits on the robots'
path to the hatch and fails on the first robot or tank over it (`titan_sidequests_line_crossings`).
The nest (#1181) runs only on MvM during a wave; its Engineer needs one free player slot. The
races, target elimination, `class` and `build` never run on MvM: every kind's modes are in
`sidequest-modes.sp`, as a table in [SIDEQUESTS-KINDS.md](SIDEQUESTS-KINDS.md) (#1663). 10 s after the server's config the log
says what can be drawn: `Team contract pool (MvM): 31 of 46 kinds: escort, ... Left out: hotzone, ...`.

The MvM kinds `giant`, `money` and `buster` (#1086, #1087, #1088) use only TF2's own robots,
credit packs and events; off MvM they answer "MvM only" and the draws leave them out.

- `giant`: the marked robot is the giant (`m_bIsMiniBoss`, not a Sentry Buster) with the most
  health that has at least 75% of its max health (#1990) and is over 900 units from the hatch. With
  none, `sm_forcecontract giant` (or a draw) waits up to 30 s for the next one to spawn. The HUD shows
  its health and how far it got to the hatch; its health is on the boss bar.
- `money`: counts the credit packs (`item_currencypack_*`) robots drop while it runs. A pack
  that disappears without a pickup (`mvm_pickup_currency`) is lost, except red packs (already
  paid out) and the packs TF2 collects when the wave ends. Markers float over packs on the
  ground.
- `buster`: the marked robot is the Sentry Buster (its stock `bot_sentry_buster` model). A
  defender's killing hit wins even though TF2 still blows a killed Buster up; a detonation of
  its own (`mvm_sentrybuster_detonate`, or its own death) fails.

How they start with `titan_sidequests_random 1` (same checks as a draw: the interval passed,
a weight above 0, not the last kind, the chance):

- a Sentry Buster spawns while a defender's sentry stands: `buster`;
- a giant robot spawns during a wave: `giant`;
- the normal draws can pick `giant` and `money` during a wave (between waves only `noupgrades`).

## Adding a kind

The files, ids and steps for a new kind, and what is still untested on a live server: [SIDEQUESTS-KINDS.md](SIDEQUESTS-KINDS.md).
