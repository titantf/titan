# Defeat the 7 Legends

A season-long community boss hunt. Seven legends wake one by one, every two days from
launch, as giant boss robots on the Mann vs. Machine and Attack on Teufort servers. Every
server hits the same health pool per legend. A legend still standing when the season ends got
away. The roster is data loaded by an admin, never code (the repo is public).

## Rollout

- Always on: the `legendsHunt` flag was removed in #1377. The public routes are listed in
  `/api/openapi.json`, `GET /api/game/v1/legends` answers the roster, and the game intake
  below always counts.
- The site's update page (`/return-of-the-legends`) shows the hunt only when
  `GET /api/legends` answers a full roster; any failure keeps the old hall of banners.

## Site API (`apps/server/src/routes/legends.ts`)

| Route | Who | What |
|---|---|---|
| `GET /api/legends` | anyone | each legend's card, health, final blow and top 10, cached 10 s |
| `GET /api/legends/me` | user | the viewer's damage, tier, vote, final blows and banners |
| `POST /api/legends/vote` | user | `{slot, choice: "bounty" \| "rally"}`: vote on an awake legend's modifier while its vote is open (409 `LEGENDS_VOTE_CLOSED`) |
| `GET /api/legends/admin` | root | roster, health and plugin fields |
| `PUT /api/legends/admin/roster` | root | load the seven (replace only before the first hit) |
| `PATCH /api/legends/admin/legends/:slot` | root | change one legend (class, loadout and looks, health, wake time) |
| `GET /api/legends/admin/ledger/:slot` | root | a legend's contribution ledger as a CSV download ([ledger](#contribution-ledger-870)) |
| `GET /api/legends/stats/...` | anyone | ledger, leaderboard, legend and player stats ([ledger](#contribution-ledger-870)) |

Each awake legend's card has `fight`: its `phase` (with `phaseLabel` and `phaseText`), today's
`orders` (code, label, goal, progress, status, endsAt) and the `vote` (options with counts,
`closesAt`, `open`, `winner`).

## The community fight (#775, `@hype/contracts/legends-fight`)

Like Renown's community goal, the whole community fights the legend at the front together.

- **Phases**, by the bar left; a phase never goes back:
  - Armour (from full): everything but the legend's weak point counts ×0.8.
  - Weak point (below 60%): the weak point counts ×3 (×2 ×1.5).
  - Last stand (below 25%): a lost wave heals 4% instead of 2%, a robot kill's chunk is ×2.
- **Robot kill**: on top of the robot's health left, a kill takes 0.2% of the bar (×3 with
  Bounty), credited to the killer.
- **Orders**: three a day for the legend at the front, from the hunt's launch hour (12:00 UTC):
  beat its robot 100 times, plus two drawn per legend and day from 10,000 kills, 5,000 assists,
  2,000,000 healing, 500 point captures and 400 tanks (a normal day is about 11,600 kills, 5,500
  assists, 2.26M healing, 600 captures, 490 tanks). A filled order takes 2% off the bar; a missed
  one heals 1%. An order made more than 6 h into its day (the legend before fell), or whose
  legend fell or whose season ended, closes without a heal. Play ticks `legends_order_ticks` in
  the event transaction; the `legends-fold` job folds them into `legends_orders`.
- **Vote**: for 24 h from its wake, every account may vote Bounty (robot kills ×3) or Rally
  (all other play ×1.25) once per legend, changeable while open. Most votes win; a tie or no
  votes is Rally. The winner holds for the rest of that legend's fight.
- **Contributor tiers**: by damage on one legend, paid once per player when it falls or gets
  away, as XP with a notification: Bronze 1,000 (250 XP), Silver 10,000 (750), Gold 50,000
  (2,000), Australium 150,000 (5,000).
- **News**: a phase reached, an order filled or missed, the vote's result and the final blow
  are one `legends_news` line each (made once by key): a card in the Discord events feed, a post
  of the "Return of the Legends" news bot in the site feed (not for a missed order), and a chat
  line on every game server (`news` of `GET /legends`, the last 30 minutes).
- **Heals** (#1002): regen, missed orders, sabotage, the healer escort, the counterattack,
  the second wind and the healing prevented in the ledger: [LEGENDS-HEALS.md](LEGENDS-HEALS.md).

## Game API (`presentation-gamemodes` domain)

- `GET /legends`: the legends awake now with their class, weapons, cosmetics, power, robot
  health and the shared pool left (pending damage included). `titan-legends` polls it every 60 s.
  `roster` has all seven at full health, asleep, awake or beaten, also after the event, for the
  Legend Eggs (#1974).
- Counter `legend:<legendId>`: a player's damage, each hit capped at 150 by the plugin. Rows
  go into `legends_deltas` inside the event transaction and are folded into the boss after
  commit, like `community:<weekId>` (inserts never conflict). The hit that empties the pool is
  the final blow; later rows of a beaten legend are dropped.
- Counter `legend:do:<code>`: everything else a player does on any server, at the rate of the
  shared damage table, by phase and modifier, on the legend at the front; ticks its orders.
  `legend:do:<legendId>:<code>` (#1791) hits the legend it names while that one is awake, else
  the legend at the front. Servers name the legend only while `GET /legends` answers
  `playById: true`.
- Both counters may end with the attacker's `:<class>:<defindex>:<team>` for the ledger (#1118):
  class `scout` to `spy` in lower case, the item definition index of the weapon that hit, team
  `red` or `blu`. A part that does not read is stored as not known and the amount still counts;
  keys that differ only in the detail share one cap.
- `legend.wave.lost {legendId}`: the server lost a wave to the legend; it heals 2% of its pool
  (4% in its last stand).
- `legend.killed {killer, legendId, remaining}`: the robot's health left and the kill chunk
  come off the pool, credited to the killer (also counted as their damage); ticks the robot
  order. Optional `killerClass`, `killerWeapon` (item definition index) and `killerTeam` go to
  the ledger. At most 20 per server and minute.
- `GET /legends` also answers each legend's `phase`, `phaseLabel` and `modifier`, and `news`:
  the news lines of the last 30 minutes (`id`, `at`, `text`).

## Contribution ledger (#870)

`legends_ledger` is the permanent statement of every contribution to a legend
(`packages/db/src/models/legends-ledger.ts`, kinds in `@hype/contracts/legends-ledger`).

- Each pool delta carries its kind, Law code, raw amount (`units`), time and source: the game
  server, its map (the install's heartbeat) and the mode from the map prefix; class, weapon and
  team when the plugin sends them, else null.
- The fold writes the deltas it applies into the ledger in the transaction that deletes them, so
  each counts exactly once; deltas dropped after the final blow stay out. Rows are buckets per
  boss, player, kind, code, UTC minute and source (`$inc` upserts on a unique `bucket` key).
- Kinds: `damage` (robot hits `boss_damage` and other play), `heal` (a lost wave or missed order,
  negative, no player), `kill`, `assist`, `uber`, `legendKill` (the robot killed), `order` (a
  filled order, no player) and `healPrevented` (a heal stopped, positive, no player; see
  [heals](LEGENDS-HEALS.md)). No Law code is über yet, so `uber` stays empty until the plugin
  sends one (any code containing `uber`).
- The ledger starts on its deploy day; earlier totals live only in `legends_damage`.

### Read API (`apps/server/src/routes/legends-stats.ts`, `@hype/contracts/legends-stats`)

`:slot` is 1–7; `season` picks a past hunt's legend (the latest hunt's when left out). An
unknown season or slot is 404 `LEGENDS_NOT_FOUND`. "Damage" is a player's pool taken: every
ledger amount with a player (hits, other play, kills, assists, über, robot kills), as in
`legends_damage`; `kills`, `assists`, `ubers` and `legendKills` count the raw `units` of
those kinds.

| Route | Who | What |
|---|---|---|
| `GET /api/legends/stats/:slot?season&unit` | anyone | A legend's stats: `totals` (damage, kills, assists, übers, robot kills, events, `healed`, `healPrevented`, `orders`), damage by class, weapon, server, team, mode and map (`share`, `players` per row, top 50 each), a `timeline` (`unit` `minute`/`hour`/`day`, default `hour`; damage, heals, orders, players per bucket, newest 1,000 buckets, `truncated`), the `finalBlow`, `participants`, `firstAt`/`lastAt` and the `top` 10. Cached 30 s. |
| `GET /api/legends/stats/:slot/players?season&page&limit&sort&order` | anyone | The full leaderboard, a numbered page (`limit` 1–100, default 50; `items`, `page`, `pages`, `total`). `sort`: `damage` (default), `kills`, `assists`, `ubers`, `legendKills`, `events` or `lastAt`; `order` `desc` (default) or `asc`. `rank` is always by damage (ties share it); `share` is of all players' damage. Cached 30 s. |
| `GET /api/legends/stats/:slot/ledger?season&cursor&limit&steamId&kind` | anyone | The legend's statement: ledger rows newest minute first, a cursor page (`nextCursor`; `total` on the first page). Filter by player (`steamId`) and `kind`. Each row: `at` (the minute), `kind`, `code`, `amount` (negative for a heal), `units`, `events`, `player`, `server` (`#12 (EU)`), `map`, `mode`, `className`, `weapon`, `team`. |
| `GET /api/legends/stats/players/:steamId?season&slot&unit` | anyone | A player's stats: every legend they hit (no query), one season (`season`) or one legend (`slot`, of `season` or the latest hunt). `legends` (per legend: damage and counts, `rank`, `percentile`, `topPercent`, `participants`, `share`, best minute, `finalBlow`), `totals`, `season` (rank and percentile over the season's legends summed; the latest season without a scope), `bestMinute`, `bestRobotLife`, `classes`/`weapons`/`maps`/`servers` with `favouriteClass` and `favouriteWeapon`, a `timeline` (default `hour` for one legend, else `day`) and `loot` (#863 rows: drops, items, credits in dollars, gems, defeat and robot payouts). |
| `GET /api/legends/admin/ledger/:slot?season` | root | Every ledger row of the legend as CSV, oldest first, streamed (`legend-<season>-<slot>-ledger.csv`, `no-store`). 10 per 10 minutes. |

- **Ranks**: by damage on the legend, ties share a rank (1, 2, 2, 4). `percentile` is the share of
  the other players out-damaged (rank 1 is 100, the last 0, alone 100); `topPercent` is
  rank ÷ participants rounded up to 0.1 ("top 0.5%"). Only players with damage take part.
- **Best life**: the ledger buckets per minute, so it cannot tell one life from the next.
  `bestMinute` is the player's best UTC minute; `bestRobotLife` is their most damage on one
  robot, from the robot loot rows of #863 (a robot life that dropped no loot row is not seen).
- **Weapons** are the item index the plugin sends, as text. Servers show as `#<number> (<region>)`.
- **Privacy**: a private profile shows as "A private player" (no SteamID or avatar) on the board,
  the ledger, the stats, the hunt's top list and the final blow (its news line too); their player stats are `hidden` with `stats` null, and a ledger
  filtered to them is empty. `loot` is null when their profile or items are private. The player
  and moderators see all of it, except on the board and the legend stats, which are the same for
  everybody.
- **Caching**: a legend's board (one `$group` per player over its ledger) is kept in memory for
  30 s, 10 minutes once it is beaten. The leaderboard, the stats' top 10 and every rank and
  percentile read it. The legend stats are cached the same way. The ledger and player stats
  are `private` (they depend on who asks).
- **Indexes**: the ledger's cursor pages sort `{ minute: -1, _id: -1 }`, so they use
  `{ bossId, minute, _id }`, `{ bossId, steamId, minute, _id }` and `{ bossId, kind, minute, _id }`;
  the export walks the first one backwards; player stats use `{ steamId, minute }`. The older
  `{ bossId, minute }` and `{ bossId, steamId, minute }` indexes (prefixes of the new ones) can
  be dropped once the new ones are built.
- **CSV columns**: `minute, steamId, userId, kind, code, amount, units, events, className, weapon,
  team, serverId, map, mode` (RFC 4180, CRLF; text starting with `= + - @` is prefixed with `'`).

## Jobs

- `legends-fold` (every 10 min): backstop for an after-commit fold that never ran; then the
  fight: today's orders, folding order ticks, filling or missing orders, closing votes.
- `legends-settle` (hourly at :27): banners and the crest a fold could not pay, contributor
  tier XP, and at the season end each legend player's own banner.
- `legends-loot` (every 5 min): the defeat loot of every beaten legend not fully paid (retries
  and the catch-up for legends beaten before loot shipped).

## Rewards

Flair banners through `FlairUnlock` (source `event`, listed to owners only):

- `banner-legend-<slot>`: everyone who hit that legend before it fell.
- `banner-legend-crest`: everyone who hit all seven, once all seven are beaten.
- A legend player gets their own legend's banner at the season end.

There is no permanent title system, so the spec's titles are not granted.

## Loot (#863)

What a fallen legend and a killed robot pay, the odds, the caps and the plugin contract:
[LEGENDS-LOOT.md](LEGENDS-LOOT.md).

## Plugin (`titan-legends`)

- Once per wave window (each MvM wave, each Attack on Teufort round) the next bot of the
  robots' side that spawns becomes an awake legend with a known class: its weapons and cosmetics
  by defindex, the giant robot model, its robot health and the title "Legend <numeral> · <name>"
  in chat, on the HUD and the scoreboard. Needs tf2attributes; without tf_econ_data it keeps the
  bot's weapons.
- Size: 1.9x through TF2's own `SetModelScale` input, so hitboxes and collision bounds grow
  with the model. Where that hull does not fit at the spawn, or the legend stands still for 6 s
  with the map in front of it where a 1.75x giant would fit (a door, a low ceiling), it is the
  MvM giant size 1.75x. The name tag floats 175 units above it.
- Health and cadence scale with the humans and the mode (#1052, `titan-legends/scale.sp`, one
  pure function each in `pure.sp` and `pure-scale.sp`): robot health is the roster's robot health times
  (1 + `titan_legends_scale_per_human` x humans) times the mode's multiplier, never more than
  the pool left or 10,000,000 (defaults: 1.5x alone, 6x with 10 players; MvM Normal 1.0,
  Intermediate 1.15, Advanced 1.3, Expert 1.5, Wave 666 2.0, Attack on Teufort 1.0, normal
  servers 1.0; humans count up to `titan_legends_scale_humans_cap`). The MvM factors are
  titan-mvm's `titan_mvm_difficulty_*`, which its robots use too on x1000. The difficulty is read
  from the mission's popfile name (`include/titan/difficulty.inc`; a community title such as "Int
  ..." too). When a human joins or leaves, the legend's robot health is rescaled and it keeps
  the same share of it. The pool and the credited damage per hit do not change. The seconds
  between legends (#910's one-wave interval, a normal server's cadence) are divided by
  (1 + `titan_legends_interval_per_human` x the humans past the first), never under
  `titan_legends_interval_min` (120 s). Every spawn writes one line to the server log:
  `titan-legends: legend spawn legend="Legend IV · <name>" id=<id> mode=mvm difficulty=advanced
  humans=6 multiplier=1.30 health=832000 next_interval=0 x1000=8.00 pool_units=104000`
  (`mode` mvm, aot or normal; `difficulty` normal, intermediate, advanced, expert, 666 or none;
  `next_interval` the seconds to the next legend after this one leaves, 0 when it is one per
  wave; `x1000` the x1000 factor below, `pool_units` the robot health without it). A rescale logs
  `Legend <legend id> rescaled for <n> humans: <health> / <max> health`.
- x1000 (#1464, #1466): while TF2x1000 is on (`tf2x1000_enabled 1`) in MvM or Attack on Teufort,
  the players hit many times harder, so the legend fights with its robot health times
  `titan_legends_scale_x1000` (5) plus `titan_legends_scale_x1000_team` (0.6) for each human past
  the first: 5x alone, 8x with 6 players, 10.4x with 10. The MvM servers use 3 and 0.35 since their weapon list has a damage limit (#1517, #1855): 3x alone, 4.75x with 6, 5.45x with 8. The pool does not see it: a hit takes the
  share of the robot health without x1000 it stands for, still at most 150, and a kill takes no
  more from the pool than on another server. Machine Attacks maps and normal servers have x1000
  off and get none of it. The factors are estimates to be tuned with the spawn and kill lines
  of the server log.
- Giant robot strength (#1083, `titan-legends/stats.sp`), on top of health and size: body
  knockback and airblast 0.1 (MvM giants 0.4), blast, bullet and fire damage taken 0.75, move
  speed 0.6; stuns and scares (TFCond_Dazed) are taken off at once; under half its max health it
  gets crits until it dies, with a chat line. Every weapon it holds gets its class's attributes
  (index = value): Soldier 2 = 2.0, 6 = 0.4, 97 = 0.4, 4 = 3.0, 103 = 1.4; Demoman 2 = 2.0,
  6 = 0.5, 97 = 0.4, 4 = 3.0; Heavy 2 = 1.75, 45 = 2.0; Pyro 2 = 2.0, secondary 6 = 0.5; Scout
  2 = 2.0, 6 = 0.5, 45 = 2.0; Sniper 2 = 2.0, 90 = 3.0, secondary 6 = 0.5; Engineer 2 = 2.0,
  6 = 0.5, 4 = 3.0; Medic and Spy 2 = 2.0, 6 = 0.5. With tf2x1000 on (`tf2x1000_enabled 1`) the
  weapon first gets the server's x1000 stats (`configs/x1000.default.txt`) and these multiply
  them (fire rate and reload never under 0.1). The list's stats that make the holder take more
  damage are set to 1 (`Legends_X1000Value`, #1464; the server log names each): with the
  Powerjack's x1001 from bullets one shot took a whole legend. Tuning without a rebuild: optional
  `configs/titan-legends-stats.cfg` (read at each spawn), blocks of `"<index or attribute
  name>" "<value>"`: `body`, `classes/<class>/{body,all,primary,secondary,melee}`,
  `legends/<legend id>/{same}`, and `enrage` (health share, 0 for none) at the top or per legend.
  `sm_spawnlegend` health and size (#1081) stay as given; these stats never change them.
- Which legend: a random one of the awake legends that can fight, never the one the server
  fought last while another can (#871). The list is `GET /legends`, read every minute and at
  map start, so a new rotation is picked up at the next wave or round with no restart. A beaten
  legend stays beaten (#1975): with none standing a wave runs without one and no neutral legend
  comes. Only a Legend Egg or staff (`sm_spawnlegend III`, not reported) brings one back.
- Looks: each cosmetic of the roster can carry the player's paint (`paint`, 0xRRGGBB), style
  (`style`) and unusual effect (`unusual`, TF2 particle id). The plugin puts them on the hat as
  item attributes (142 and 261 paint, 542 style, 134 unusual, Unusual quality), so the legend
  wears the player's own loadout, the same one as its card on the site. A cosmetic the class
  cannot wear is skipped.
- The legend is on the robots' side, the side with no humans: BLU on Machine Attacks and while
  the humans defend on Attack on Teufort, RED while they play BLU there. So every human can hurt
  it and it fights every human. The roster team only colours the name. On Attack on Teufort a
  round won by the legend's side counts as a lost wave. With humans on both sides (AOT's mixed
  mode, off on Titan) it stays BLU.
- On MvM the legend is a support robot (#1840, `titan-legends/mvm-support.sp`): the robot it is
  made from leaves its wave group, so the next robots, the next group and the end of the wave
  never wait for it, and the wave bar shows it under Support with its class icon. When the last
  normal robot dies the wave ends as usual and a legend still alive leaves with it: no kill is
  reported, the shared pool stays as it is and it can join a later wave. The credits of the robot
  it is made from drop when it dies. The last robot of a wave never becomes a legend. The server
  log has two lines, both with `(#1840)`: `... is a support robot: released from its wave group
  yes ...` when it joins, and `... out for <t> s of wave <w>: <x> robots spawned meanwhile, <y>
  times with every other robot dead, the wave ended with it alive` when it leaves.
- Neutral legend on normal servers (#862, `titan-legends/neutral.sp`, `neutral-fight.sp`; server side only, no
  client files): on CTF, CP, KOTH and payload maps with a nav mesh, while a round runs, with at
  least `titan_legends_normal_min_humans` (6) humans, every `titan_legends_normal_interval`
  (900 s, shorter with more humans) after the last one left or the map started, the plugin adds
  one TFBot (`tf_bot_add`, on the team with fewer players; a `fill` or `match` bot quota is held
  while it is out) and makes it an awake legend near a player, away from the objectives and
  the spawns. The cadence brings one neutral legend at a time (admins and eggs may add more, see
  "Several legends at once"); not in a titan-modes mode unless its id is in
  `titan_legends_normal_modes`. Both teams fight it: while it is out the server turns
  `mp_friendlyfire` on quietly and blocks every hit between two players or buildings of one
  team that does not involve the legend, so bullets, melee, projectiles, flames, afterburn,
  bleed and sentries of both teams land on it and teammates still cannot hurt each other. It
  hunts both teams: it takes the side opposite its target (at most every
  4 s; with nobody, it changes sides every 20 s), through ChangeClientTeam (the silent
  path of #1079, never a team prop on the bot), so it never respawns and its sentries follow.
  With several neutral legends out each picks its own side. A fatal hit from its side of the moment moves it across
  first, so TF2 credits a normal kill and assists, and its damage scores on the pool for both
  teams like MvM. It cannot capture, carry or return the intelligence, block a capture, use a
  resupply locker or be healed, and its side never wins through it. Standing still for 20 s,
  or 10 s within 768 units of a spawn point, it moves to another place. It leaves at the
  round end, the map change and plugin unload; its bot is kicked and the bot quota and
  friendly fire go back as they were. Side effect while it is out: projectiles of one team
  collide with teammates (they deal no damage). On the scoreboard it is under no team and in no team's player number (#1745, `neutral-board.sp`).
- How neutral robots move (#1960, `titan-legends/neutral-hunt.sp`, `include/titan/botwalk.inc`; cvar
  `titan_legends_hunt`, on): TF2's own bot brain walks every bot to the point, cart or flag, so for neutral legends and
  guest robots the plugin replaces the walking keys and leaves aiming and shooting to that brain. Target: who hurt it in
  the last 8 s, else the nearest player, one in sight first; never cloaked players or players in or by a spawn. The team
  hunted less so far counts as nearer. With nobody to hunt it walks to random places away from objectives. Ways come from
  TF2's nav mesh, one path search a tick for all robots together. Not on robot servers or without a nav mesh. The server
  log has a `Neutral hunt:` line for each target, and a summary with the cost of the path searches when a robot is done.
- Guest robots (#1589, `titan-legends/guest.sp`): titan-mvm asks for a plain robot on a normal server with
  `TitanLegends_AddGuest(class, tag, reason)`, `TitanLegends_OnGuestSpawned` says when it stands there, and
  titan-mvm makes it an Overclocked, Australium or Cursed robot (`titan-mvm/charge-guest.sp`, cvars
  `titan_mvm_guest*`, command `sm_specialrobot`, on normal servers for owners only because a guest
  pays XP). A guest is neutral like a neutral legend (same side
  changes, friendly fire rules, objectives, scoreboard and bot quota) but is no legend: no pool, loot, HUD or poll. All
  guests out share one side and never hurt each other. None comes while a legend is out or coming, and the
  guests leave when a legend is coming, at the round end and at the map change. The server log has one
  `Special robot:` line for each robot that joins, is destroyed (with its XP) or leaves, and one for each new
  reason why none came.
- Overcharge Storms of the network (#1973, `titan-mvm/charge-network.sp`, cvar `titan_mvm_storm`): every server asks
  `GET /storms` each minute and at map start, and counts with the API's clock, so a Storm starts and ends everywhere at
  the same moment and goes on after a map change. MvM maps get 3x the charged robots, normal servers one guest robot
  every `titan_mvm_guest_storm_wait` seconds, up to `titan_mvm_guest_most` at once, all for 1.5x XP. The other guest
  rules stay: enough humans, no legend, not on the idle server, the XP cap. While the API is away the last plan
  stays; a Storm that is gone from the plan ends. Chat says it 10 min and 1 min before, at the start and at the end,
  and the right panel counts down. `sm_overchargestorm` starts one on one MvM map only. The server log has an
  `Overcharge Storm start:` and `end:` (or `cancelled:`) line with the event id, its unix times, `mvm`, `normal` or
  `none` (no special robots there), and the special robots since the start and in the 15 min before.
- Special robots on MvM maps (#1639, `titan-mvm/special*.sp`): `sm_specialrobot` (flag `b`) brings in up to 6
  Overclocked, Australium or Cursed robots near where the staff member aims, or turns living ones (`@aim`,
  `@blue` or a name). They give no XP, drops, stats or progress (`Titan_IsForcedRobot` in
  `include/titan/stafftest.inc`), a robot brought in never counts for the wave, and the run is not ranked.
  The server log has a `Special robot:` line for each. `sm_admin` lists it under Test, with Team Contracts.
- Admin commands (#898, `titan-legends/admin.sp`, root only, in the admin log):
  `sm_spawnlegend [legend id, numeral or name] [health] [size] [test]` spawns the awake legend (or the one
  named) where the admin aims: on a robot server the nearest robot of the robots' side becomes
  it, on a normal server a bot joins and becomes the neutral legend there (whatever the cadence,
  the humans or the map). `test` reports nothing to the API (no counters, kill, lost wave or
  loot). `sm_despawnlegend` with no argument removes every legend on this server, with a legend id or
  `#userid` only that one (no kill reported); `sm_legends` lists every legend out here and the
  roster of the last poll with each pool's health.
- Several legends at once (#1080): every legend has its own slot (`globals.sp`: `g_iBoss[slot]`
  and the per-legend arrays, `Legends_SlotOf(client)`), so its health, fight, damage share,
  loot, kill feed, HUD, power, signature, Larper, healing, scale, stats and side are its own.
  `titan_legends_max_active` (default 3, 1 to 8) is the most out at once, legends whose bot is
  still joining included; the admin command, the egg and the wave all refuse above it, with the
  reason. The wave brings one pool legend at a time and the neutral cadence one neutral legend at
  a time; admin spawns and eggs may add more up to the cap. Legends never hurt, heal or share
  the pool with each other; two on different sides fight like players. The boss bar follows the
  legend with the lowest share of its health.
- Spawn options (#1081, `titan-legends/spawn-options.sp`): `health` (1 to 10,000,000) and `size`
  (model scale through `SetModelScale`, so the hull grows too; clamped to 0.5 to 3.0) of
  `sm_spawnlegend` change only that spawn; 0 or `-` keeps the default. The robot gets that
  health (HUD, boss bar, loot cap) and is not rescaled for the humans, but the pool still loses
  the configured robot health: each scored hit reports the share of the configured health it
  took (at most 150) and the kill's `remaining` is the rest. Above the giant size a legend stuck
  for 6 s still shrinks to 1.75x.
- Hit guard (#1152, `titan-legends/hit-guard.sp`): a hit that takes more in TF2 than the 150 `Fight_OnTakeDamage` let through (it grew after that hook) is held to it in the post hook, before TF2 checks for a death; the first held hit of a life and every 100th are logged as `legend hit held to the cap` with the weapon, damage type and custom kill. A second after a spawn the max health is checked against the robot health (`legend health check`). A promoted MvM bot drops its popfile's weapon restrictions, `SuppressFire`, `IgnoreEnemies` and its sniper, spy or engineer mission, so it fights as the legend.
- Boss health bar (#1082, `titan-legends/bossbar.sp`, server side): TF2's own bar of MONOCULUS
  and the Horsemann (`monster_resource`, `m_iBossHealthPercentageByte`; one is created when the
  map has none) shows the legend's health over its robot health on its spawn, on every hit and
  every 0.5 s, and empties when it dies or leaves. While a MONOCULUS, Horsemann, Merasmus or MvM tank is alive the bar is theirs. With several legends the bar shows the one with the lowest health share and moves to the next when it dies (#1080).
  The text under it (`Fight_ShowHud`) is what the bar cannot show: the name, the health now and in total
  (`84,200 / 120,000 HP`, always, #1839), "Your damage" and how many legends are out ([HUD.md](HUD.md)). No stage.
- Legend Eggs (#1075, `titan-legends/egg.sp`, pure logic in `egg-pure.sp`, natives in
  `include/titan/legends.inc`): seven consumables, "Legend Egg I" to "Legend Egg VII" (Exotic,
  the Horsemann Egg's price), each hatches the legend in that roster slot through the same
  spawn path as `sm_spawnlegend` (`Legends_SpawnAt`). An egg works at any time, whether its legend
  is awake, asleep or beaten and also after the event (#1974, `egg-roster.sp`): the plugin keeps the
  `roster` of `GET /legends` and saves each legend in `data/titan-legends/egg-<slot>.json`, so eggs
  hatch while the API is away. The legend stays until it is destroyed or its time is up, and its
  fight counts for the "Defeat the Legends" contract of everyone who helped. titan-consumables calls
  `TitanLegends_CanSpawnFromEgg` when the egg is used and `TitanLegends_SpawnFromEgg` when it
  is applied (both optional natives); a refusal leaves the egg unspent. On a robot server
  (MvM, AOT) it needs a wave: the robot nearest the aim point becomes the legend; outside a
  wave it is refused ("start the wave first"). On a normal server a bot joins at the aim point
  as the neutral legend; if that bot never comes (`TitanLegends_OnEggFailed`) the egg goes
  back. Refused, not spent, with the reason in chat: eggs off (`titan_legends_eggs 0` or a
  mode where legends are off), no tf2attributes, the cap of legends out
  (`titan_legends_max_active`, bots coming included), the player's own cooldown
  (`titan_legends_egg_cooldown`, 600 s from that player's last hatch, kept per Steam account,
  with the seconds left; two players' eggs, or two legends of different eggs, never wait for
  each other), a legend this server never heard of, no room at the aim point. A hatched
  legend has the origin `egg`: no counters, kill or lost wave reach the pool and its law
  codes score nothing. It drops no loot either (#1974): eggs are for fun. Chat to all: "<player> hatched Legend I · <name>!". Each check
  logs `Legend egg: <what> steamid <id> slot <n> mode <mvm|aot|normal> map <map> gamemode <titan-modes id or -> result <code>`.
- "Be Legend I" to "Be Legend VII" (#1229): a player becomes the legend of that slot until they die or
  the round ends. titan-consumables owns the item, health, powers, buttons and way back (`playerboss.sp`
  and `playerboss_*.sp`); `titan-legends/playerlook.sp` only says who the legend is
  and gives the weapons and cosmetics. No fight starts and the pool, loot and counters are not touched.
  The player is neutral (#1904, `titan-legends/neutral-player.sp`): both teams fight them and they fight
  both, with the boss health bar, and they capture nothing. Their real team number never changes; nobody
  is hurt by them in a spawn room or from inside one. Sentries and bots of the real team do not aim at them.
  Be the Horsemann, Be the Merasmus and Be the Saxton Hale run on the same table. Normal servers only, one at a time, 5
  minutes between two. Plugins that pay for kills or damage ask `Titan_IsPlayerBoss`
  (`include/titan/playerboss.inc`) and pay such a player nothing.
- Reports damage, kills and lost waves as above, and credits law `boss_damage` per hit.
- Powers (all scripted, `titan-legends/powers.sp`):
  - `sentryNest`: two level 3 sentries beside the legend, repaired while it is near.
  - `rocketJump`: every 10 s a launch; the landing blasts enemies within 220 units.
  - `larper` (The Larper, Lecubon's own design, #973; `titan-legends/larper.sp`): at each
    spawn a Soldier gets a random rocket launcher that deals damage (Rocket Launcher, Original,
    Direct Hit, Black Box, Liberty Launcher, Cow Mangler 5000, Air Strike, Beggar's Bazooka;
    never the Rocket Jumper), a random banner (Buff Banner, Concheror, Battalion's Backup; rage
    builds as normal) and the Ham Shank; a legend whose own power is `larper` also wears the
    Crone's Dome in Aged Moustache Grey (added when the roster's cosmetics lack it). Then it
    rolls one of four modes, told in chat, centre text and a stock sound:
    - Normal: nothing extra ("only larping today").
    - Mad: while below half health, crits plus all three banner effects (mini-crits, speed
      and heal on hit, resistance and crit immunity); the banner effects, not the crits, also
      go to its robots within 450 units.
    - Death: a beam ring of 128 units around it; every 3 s each enemy player inside loses 20%
      of their own max health (players only, never buildings or allies).
    - Tryhard: every 15 s another launcher from the list, with a sound and the giant's weapon
      attributes (#1083); the Ham Shank while an enemy player is within 150 units, the
      launcher again when they leave.
    The old key `barrage` is read as `larper`. `titan_legends_larper_mode` (-1 random, 0 to 3)
    forces a mode for a test.
  - `arrowVolley`: fires twice as fast; every 10 s, 4 s of mini-crits.
  - `revengeCrits`: a sentry; when it falls the legend gets revenge crits; rebuilt 20 s later.
  - `cloak`: every 12 s, 4 s invisible; a spy legend disguises as its last victim.
  - `kritzkrieg`: robots within 450 units heal 30 a second; every 15 s the legend and those
    robots get 6 s of crits.
  - `brawl`: every 12 s, 4 s faster and harder to hurt.
  - `mimic`: borrows one of the powers above each time the legend wakes, and says which in
    chat. A borrowed `larper` rolls its modes without the Soldier weapons (Tryhard only switches
    to melee and back).
- Signature skills (#867, `titan-legends/signature.sp` and `signature-skills.sp`; the same
  numbers as `LEGEND_SIGNATURES` in `packages/contracts`, so the site can show them): one per
  legend on top of its power, keyed by the roster power (a mimic legend keeps its own skill).
  Each cast is told in chat and as center text with a stock voice line or sound and a marker
  on the floor, lands after the wind-up, then waits out the cooldown; at most the cap per
  fight (each time the legend joins a server). The first cast comes 20 s after the legend
  joins, and only with a target in reach. Damage is a share of the victim's max health.
  Targets: the other team; where the legend is neutral (not a robot server, #862) both teams.
  A hit on a teammate of the legend's bot comes from the world (TF2 drops a hit between
  teammates) and the kill feed still credits the legend. `titan_legends_signatures 0` turns
  them off.

  | Power | Skill | Wind-up | Cooldown | Cap | What it does |
  | --- | --- | --- | --- | --- | --- |
  | `kritzkrieg` | Nuclear Option | 3 s | 50 s | 3 | titan-consumables' nuke (`TitanConsumables_LaunchNuke`) on the spots where most targets stand, 1200 units apart: 1, 2 at 8+ humans, 3 at 16+. A 5 s countdown on screen, then everyone within 1200 units dies; the kill feed shows the legend with the nuke icon. |
  | `brawl` | Wall of Text | 2 s | 25 s | 6 | Shockwave within 500 units (+15 per human, up to 800): 25%, thrown back, slowed 2 s. |
  | `mimic` | Purple Inferno | 2 s | 25 s | 6 | 1 ring of fire (+1 per 8 humans, up to 3), a second apart: within 650 units, set alight, pushed back, 10%. |
  | `arrowVolley` | Hunter's Mark | 3 s | 30 s | 5 | Marks for death the nearest 1 (+1 per 6 humans, up to 4) within 2500 units, then shoots each one still in range through walls (a beam): 40%. |
  | `revengeCrits` | Thread Lock | 2.5 s | 30 s | 5 | A bell, then within 500 units (+15 per human, up to 800): stunned in place 2 s, 10%. |
  | `cloak` | Backstab Tour | 2 s | 30 s | 5 | Invisible, then behind 1 target (+1 per 8 humans, up to 3) a second, whoever hurt it most first (else the nearest), only where there is room and no wall: 60%. |
  | `larper` (old key `barrage`) | Banner Barrage | 2.5 s | 30 s | 5 | A marker under the nearest 1 (+1 per 6 humans, up to 4) within 1500 units, fixed where they stood; then rockets (explosions) on each marked spot: 30% to every target still within 200 units of one. Not one of The Larper's modes. |
- Kill feed (#864, `titan-legends/killfeed.sp`, the table in `killfeed-pure.sp`): each legend
  has its own kill feed text and a stock TF2 kill icon (the game's own HUD icons, nothing to
  download), keyed by the roster power like the signature skills. A kill by the legend shows
  "Legend V · Leeroy + Hunter's Mark", its icon, then the victim: the text is TF2's own
  `assister_fallback` of `player_death` (the text the kill feed shows when `assister` is -1),
  so no name changes and no fake player. A kill on the legend shows the stock skull in its red
  crit frame with the giant mark (`TF_DEATHFLAG_MINIBOSS`); a real assister stays. Only what
  players see changes: the game's own event still reaches every plugin and the scores
  unchanged with its broadcast turned off, and each human gets a copy with the legend's text and
  icon. The legend's kills are also told in chat, one line per 0.5 s batch ("Legend I · Jun
  [Nuclear Option] took out <player> and 3 more."). `titan_legends_killfeed`: 0 off, 1 the kill
  feed only, 2 the kill feed and the chat line (default).

  | Legend | Power | Kill feed text | Icon (`weapon`) |
  | --- | --- | --- | --- |
  | I Jun | `kritzkrieg` | Nuclear Option | `spellbook_meteor` |
  | II Poot Man | `brawl` | Wall of Text | `merasmus_zap` |
  | III Lecubon | `larper` (`barrage`) | The Larper | `headtaker` |
  | IV Eightsheer | `mimic` | Purple Inferno | `spellbook_fireball` |
  | V Leeroy | `arrowVolley` | Hunter's Mark | `eyeball_rocket` |
  | VI dude | `revengeCrits` | Thread Lock | `spellbook_lightning` |
  | VII fk456 | `cloak` | Backstab Tour | `spellbook_teleport` |
  | Kill on any legend | | | `skull_tf`, crit frame, giant mark |

  To see it: `sm_spawnlegend <numeral> test`, then let the legend kill you and kill it.
- Signature weapon (#863, `titan-legends/weapon-drop.sp`, `weapon-hold.sp`, `weapon-give.sp`,
  `weapon-copies.sp`, pure logic in `weapon-pure.sp`): when the legend robot dies it drops its
  signature weapon where it fell, the first weapon of its loadout a player can hold (no shield,
  builder, sapper or PDA); The Larper drops the launcher it fought with. The stock world model turns
  and glows in the color of its rarity (#1656: Legendary, or Mythic or Exotic by its tier), with a
  marker and a chat line; its name has that color in chat, over the weapon on the ground (#1661,
  `include/titan/ground-weapon.inc`), and on the screen when its holder switches to it
  (`weapon-names.sp`). The first human of the legend's class (either team) who
  presses TF2's pickup key at it (#1348, `weapon-pickup.sp`) gets it in place of theirs, active,
  with the exact stats it had on the legend (`stats.sp`) and a killstreak sheen, and once in their
  titan inventory (`items.weapon.keep`). A player has one found weapon per slot, a legend's or a
  robot's (`titan-robotweapons`, #1682): taking another for that slot puts the one they had on the
  ground, and the other slots stay as they are. They keep it until the round or wave ends: a death
  or a resupply gives it back, and a class change keeps it for when they return, as with a robot
  weapon. TF2's own dropped copies are removed, so the stats never pass on. A drop nobody takes
  vanishes after 60 s. It keeps the size it had on the legend (#1422,
  `include/titan/giant-hands.inc`): on the ground, and while it is out the holder's hands grow with
  it (`m_flHandScale`, looks only) and then go back to their own size. First person stays normal:
  TF2 sends no size for view models. It keeps the sounds it had on the legend too (#1520,
  `include/titan/giant-sounds.inc`, shared with `titan-robotweapons`): TF2 has giant sounds for the
  stock minigun and the stock rocket launcher and picks them by the weapon's team number, so a held
  one shows number 4. The minigun loop is TF2's own and ends as on any minigun. Root-only
  `sm_legendweapon <legend number 1-7> <player>` makes the same drop in front of a player for a test
  (no fight, kill or reward).
- Robot loot (#863, `titan-legends/robot-loot.sp`): right after `legend.killed` the plugin
  sends `legend.loot` with each human's scored damage on that robot (the HUD's "Your
  damage", capped at the robot health) and `life` `<unix time>-<bot user id>`, and prints
  each player's `text` from the result to that player, each item in the colour of its rarity
  (`drops`, #1854). The defeat loot needs nothing from
  the plugin (the API pays it after the final blow).
- Community target (#871, `titan-legends/target.sp`, pure logic in `target-pure.sp`): from
  `target` and `now` of `GET /legends`, every server tells each player on their first spawn
  of a map, and everyone in a team when the next turn takes over: "Community target: Legend
  IV · <name>, next in 2h 13m: Legend V · <name>." ("(defeated)" after a beaten target).
  Nothing while the hunt is over.
- Untested on a live server.
