# HUD text of the game plugins

The one rule: **no plugin text for what TF2's own HUD already shows.** TF2 has the clocks, the wave number, the
robot icons, the credits, the boss or Tank bar and the players' health. A text next to one of them says only what
that element cannot: which Legend it is, your damage (titantf/titan#1649). A Legend's health is the
one exception, below.

- **Clocks**: never as text. Attack on Teufort's own clock text is off (`aot_clock_hud 0`,
  `game/custom/mvm/cfg/aot.cfg`).
- **Boss health**: on TF2's boss bar, which has no numbers. A Legend's text always has them, also while the bar shows
  that Legend: the health it has now and its total in this fight, `84,200 / 120,000 HP` (titantf/titan#1839). No
  percent and no stage of the fight. Line 1 is its name, line 2 its health, line 3 your damage and, with more than
  one out, how many Legends there are. It is the same for every Legend on every server.
- **Places**: the top of the screen is TF2's. The wave panel, its icons and the boss or Tank bar end at about 17%
  of the height on the stock HUD, and at 19.6% on MystHUD with a boss and a Tank (titantf/mysthud#53). Centred text near the top uses the heights in
  `include/titan/common/hudplace.inc`, never a number of its own:

| Height | Name | For |
| --- | --- | --- |
| 0.20 | `TITAN_HUD_TOP_Y` | what stays while you play, three lines: the Legend, the question of a Trivia Blitz, the jackpot on the Idle server. After a mission: its rating |
| 0.312 | `TITAN_HUD_NEWS_Y` | a few seconds of news, two lines: level-ups, Team Contract, a wait for the server, the New Year countdown, a new wave |
| 0.386 | `TITAN_HUD_TANK_Y` | one line under the news: a new tank's health (Mann vs. Machine) |
| 0.386 | `TITAN_HUD_MUSIC_Y` | two lines under the news, 10 seconds: whose REM plays at the end of a round, or whose round start music. It ends where TF2's win panel starts |
| 0.76 | `TITAN_HUD_WEAPON_Y` | Mann vs. Machine, 2.5 seconds after every switch to a custom weapon: its name with its wear in the color of its rarity, such as "Soldier's Rocket Launcher (80%)" (#1661), above the health and the ammo. TF2's own label says the stock weapon's name: the player's game writes it, and a server cannot change it |
| 0.62 | `TITAN_HUD_WEAPON_GOAL_Y` | the same name on every other map: flags, control points and the cart are at the bottom there |

- **Run timer** (MvM, #1653): in the game's hint panel, as `Wave 3   1:05.123` and `Run   12:31.456`, without its sound,
  drawn every `titan_mvm_timer_rate` seconds (0.1, #1832) during a wave; another plugin's hint stays
  4 seconds first. The best times, the stars and `(unranked)` or `(invalid)` (#1831) are in the side panel. A new
  plugin does not send a hint more often than it must: each one covers the clock.
- **Strange display** (Idle server only, #1754): the left edge, 0.03 from the side and 0.2 from the top, up to 11
  lines: under the level HUD and above the chat.
- **Farm time** (Idle server only, #1754): one line above it, at 0.03 and 0.16, while a farm perk works.
- **Jackpot** (`titan-casino/jackpot.sp`), for players in the round: the left edge at half the height, four lines. On the
  Idle server the strange display is there, so it is centred at `TITAN_HUD_TOP_Y`, in three lines.
- **Trivia Blitz** (#6912): at `TITAN_HUD_TOP_Y`. A player who has another centred text there, such as a Legend, gets the
  question and its answer at `TITAN_HUD_NEWS_Y` (`titan-consumables/trivia_hud.sp`).
- **New Year countdown** (#3254): at the height of the news for a minute and a half around each midnight. It makes way for
  any other centred text there, of any plugin or map, for as long as that one shows (`titan-seasonal/newyear_hud.sp`).
- **Two plugins at the height of the news** (#3423): level-ups and the Team Contract are drawn with
  `include/titan/common/hudnews.inc`. They wait for "Wave 3 of 7", and come back after it when it cut them short.
- **titan.tf logo** (#7081): "titan.tf" in the site's blue for 5 seconds after each spawn, in every game mode, at 0.22
  from the left and 0.88 from the top (`TITAN_HUD_LOGO_X`, `TITAN_HUD_LOGO_Y`). On the stock HUD that is right of the
  class picture and the health, on a 4:3 screen too (there the glow of a full overheal can reach it). On MystHUD it is under the class icon and above
  the canteens. The old place, 0.13 and 0.91, was on the health cross. When the player moved the level HUD there, it
  stands right under the level text. Setting `logo`, on by default (`titan-hud/logo.sp`).
- One line of HUD text is about 3.7% of the height. Count your lines before you pick a place.
- **First steps** (side panel, #2089): a new player's current step, what it asks for with its count and what it pays,
  drawn by `titan-challenges` with an empty line between the parts. It shows by itself, without tracking, once they
  picked a team and a class, and leaves when the last step is done. The step for the next day shows for 90 seconds
  per join until it opens. A step that cannot progress on the map is left out.
- Survival missions have no text of ours: TF2's wave panel shows them. Side objectives are on the side panel of
  `titan-hud`, at the edge of the screen.
