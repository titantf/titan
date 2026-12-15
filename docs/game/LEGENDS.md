# Defeat the 7 Legends

A season-long community boss hunt. Seven legends wake one by one, every two days from
launch, as giant boss robots on the Mann vs. Machine and Attack on Teufort servers. Every
server hits the same health pool per legend. A legend still standing when the season ends got
away. The roster is data loaded by an admin, never code (the repo is public).

## Switch

- Flag `legendsHunt` (off by default). While it is off the public routes 404 and are left out
  of `/api/openapi.json`, `GET /api/game/v1/legends` answers an empty list, and the game
  intake below is ignored.
- The site's update page (`/return-of-the-legends`) shows the hunt only when
  `GET /api/legends` answers a full roster; any failure keeps the old hall of banners.

## Site API (`apps/server/src/routes/legends.ts`)

| Route | Who | What |
|---|---|---|
| `GET /api/legends` | anyone (flag) | each legend's card, health, final blow and top 10, cached 10 s |
| `GET /api/legends/me` | user (flag) | the viewer's damage, final blows and banners |
| `GET /api/legends/admin` | root | roster, health, plugin fields and the flag |
| `PUT /api/legends/admin/roster` | root | load the seven (replace only before the first hit) |
| `PATCH /api/legends/admin/legends/:slot` | root | change one legend (class, loadout, health, wake time) |

The admin routes answer while the flag is off, so a roster can be loaded and checked first.

## Game API (`presentation-gamemodes` domain)

- `GET /legends`: the legends awake now with their class, weapons, cosmetics, power, robot
  health and the shared pool left (pending damage included). `titan-legends` polls it every 60 s.
- Counter `legend:<legendId>`: a player's damage, each hit capped at 150 by the plugin. Rows
  go into `legends_deltas` inside the event transaction and are folded into the boss after
  commit, like `community:<weekId>` (inserts never conflict). The hit that empties the pool is
  the final blow; later rows of a beaten legend are dropped.
- `legend.wave.lost {legendId}`: the server lost a wave to the legend; it heals 2% of its pool.
- `legend.killed {killer, legendId, remaining}`: the robot's health left comes off the pool,
  credited to the killer (also counted as their damage).

## Jobs

- `legends-fold` (every 10 min): backstop for an after-commit fold that never ran.
- `legends-settle` (hourly at :27): banners a fold could not pay, and at the season end each
  legend player's own banner.

## Rewards

Flair banners through `FlairUnlock` (source `event`, listed to owners only):

- `banner-legend-<slot>`: everyone who hit that legend before it fell.
- `banner-legend-crest`: everyone who hit all seven, once all seven are beaten.
- A legend player gets their own legend's banner at the season end.

There is no permanent title system, so the spec's titles are not granted.

## Plugin (`titan-legends`)

- Once per wave window (each MvM wave, each Attack on Teufort round) the next BLU bot that
  spawns becomes an awake legend with a known class: its weapons and cosmetics by defindex, the
  giant robot model, its robot health and the title "Legend <numeral> · <name>" in chat, on the
  HUD and the scoreboard. Needs tf2attributes; without tf_econ_data it keeps the bot's weapons.
- The robot is always BLU; the roster team only colours the name. On Attack on Teufort a BLU
  round win counts as a lost wave.
- Reports damage, kills and lost waves as above, and credits law `boss_damage` per hit.
- Powers (all scripted, `titan-legends/powers.sp`):
  - `sentryNest`: two level 3 sentries beside the legend, repaired while it is near.
  - `rocketJump`: every 10 s a launch; the landing blasts enemies within 220 units.
  - `barrage`: every rocket comes with two more; nearby robots get the Battalion's Backup
    buff; below half health the legend speeds up.
  - `arrowVolley`: fires twice as fast; every 10 s, 4 s of mini-crits.
  - `revengeCrits`: a sentry; when it falls the legend gets revenge crits; rebuilt 20 s later.
  - `cloak`: every 12 s, 4 s invisible; a spy legend disguises as its last victim.
  - `kritzkrieg`: robots within 450 units heal 30 a second; every 15 s the legend and those
    robots get 6 s of crits.
  - `brawl`: every 12 s, 4 s faster and harder to hurt.
  - `mimic`: borrows one of the powers above (any class, so not `barrage`) each time the
    legend wakes, and says which in chat.
- Untested on a live server.
