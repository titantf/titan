<!-- Hand-made snapshot of the live server on 2026-12-21, not generated: see README.md in this folder. -->
# Titan plugins (live server, plugins-v3.1.0.136)

The `sm_` commands of the titan plugins in the live server's `sm plugins list`, read from the `plugins-v3.1.0.136` tag (titan-*) and `game/server/plugins` (ported plugins). Flags are SourceMod admin flag letters. The generated references for `main` are `apps/fumadocs/content/docs/commands.mdx` and [../../ops/staff-commands.md](../../ops/staff-commands.md).

## Titan Farm

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_farm` |  | player |  | Open your Titan Farm: water, harvest and plant |

## Titan API

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_titanapi_status` |  | admin | `z` | Titan API state, outbox depth, breaker timers. |
| `sm_titanapi_flush` |  | admin | `z` | Flush counters and the outbox now. |
| `sm_titanapi_reload` |  | admin | `z` | Re-read configs/titan/api.cfg and probe. |
| `sm_titanapi_selftest` |  | admin | `z` | Emit debug.echo events (dev servers) and check ordering. |

## Titan Casino

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_coin` | `sm_coins`, `sm_random`, `sm_toss`, `sm_flip`, `sm_flips`, `sm_flipc`, `sm_flipcoin`, `sm_coinf`, `sm_coinflip` | player |  | Coinflip: flip for fun or start a duel |
| `sm_rps` | `sm_rock`, `sm_stone`, `sm_paper`, `sm_scissor`, `sm_scissors` | player |  | Betrayal rock, paper, scissors |
| `sm_coinbet` |  | player |  | Start a coinflip duel: !coinbet <amount> |
| `sm_rpsbet` |  | player |  | Start an rps duel: !rpsbet <amount> |
| `sm_dep` | `sm_deposit`, `sm_jp`, `sm_jack`, `sm_pot`, `sm_jackpot` | player |  | Deposit credits into the jackpot: !jackpot <amount> |
| `sm_jackpot_slidetest` |  | server |  | <winner userid> <result after seconds> (test builds only) |
| `sm_mg` | `sm_mini`, `sm_minigame`, `sm_minigames`, `sm_game`, `sm_games`, `sm_arcade`, `sm_casino` | player |  | Open the casino |
| `sm_tow` | `sm_tower`, `sm_towers` | player |  | Play towers: !towers <amount> |

## Titan Cheats

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_cheats` |  | player |  | List your active cheat codes and the server's shared cheat code |

## Titan Consumables

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_light` |  | player |  | Remove your glowing dust |
| `sm_c` | `sm_con`, `sm_cons`, `sm_consum`, `sm_consume`, `sm_consumable` | player |  | Use a consumable: sm_c [1-8] |

## Titan Contracts

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_j` | `sm_jm`, `sm_job`, `sm_jobm`, `sm_jobmarket`, `sm_jobsmarket`, `sm_cont`, `sm_contract`, `sm_contracts`, `sm_contracker`, `sm_jobs` | player |  | Open the ConTracker. |

## Titan Dodgeball

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_deathnotify` |  | server |  | <attacker> <victim> <speed> <deflections> <rocket> (dodgeball plugin) |
| `sm_updatespeed` |  | server |  | <attacker> <victim> <speed> <deflections> <rocket> (dodgeball plugin) |
| `sm_dtop` |  | player |  | Dodgeball top players |

## Titan Effects

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_volume` | `sm_vol` | player |  | Set the volume of Titan sounds: <percent 0-100> |

## Titan Hop

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_hop` | `sm_servers`, `sm_serverhop` | player |  | Open the server hop menu: join another Titan server. |

## Titan Items

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_bp` | `sm_backpack`, `sm_in`, `sm_inv`, `sm_inventory`, `sm_item`, `sm_items`, `sm_sell` | player |  | Open your backpack |
| `sm_si` | `sm_search`, `sm_searchinv`, `sm_searchinventory` | player |  | Search your backpack: sm_si <text> |
| `sm_ch` | `sm_chest`, `sm_chests`, `sm_openchest`, `sm_openchests` | player |  | Your unopened chests |
| `sm_misc` | `sm_miscellaneous`, `sm_passive`, `sm_consumables`, `sm_em`, `sm_emote`, `sm_emotes`, `sm_bad`, `sm_badge`, `sm_badges`, `sm_nt`, `sm_nd`, `sm_cd`, `sm_bca`, `sm_mc`, `sm_ur`, `sm_dc`, `sm_trail`, `sm_trails`, `sm_rem`, `sm_rems`, `sm_dt`, `sm_cr`, `sm_wep`, `sm_allbubbles` | player |  | Backpack items of one type |
| `sm_equip` | `sm_loadout`, `sm_lo` | player |  | Your loadout |
| `sm_ref` | `sm_refresh` | player |  | Re-roll random slots and reload your loadout |
| `sm_preset` |  | player |  | Switch loadout preset: sm_preset <A-H\|1-8> |
| `sm_ragdoll` | `sm_ragdolls` | player |  | Pick how your body looks when you die, and those of your kills |
| `sm_titles` | `sm_title` | player |  | Pick the title you show, or None |
| `sm_pre` | `sm_preview` | player |  | Preview an item: sm_preview <item id> |
| `sm_store` |  | player |  | The store hub |
| `sm_to` | `sm_trade`, `sm_trader`, `sm_trading`, `sm_tradeoffer`, `sm_tradeoffers` | player |  | Send a trade request to a player on this server |

## Titan Law

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_lawdebug` |  | admin | `b` | Toggle printing of law events to your console. |

## Titan Legends

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_despawnlegend` |  | admin | `z` | sm_despawnlegend [legend id, numeral or name, or #userid]: remove that legend on this server, or every one wit |
| `sm_legends` |  | admin | `z` | List the legends: pool health and who is awake |

## Titan Maps

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_rate` |  | player |  | Rate the current map (1 to 5 stars) |
| `sm_rating` |  | player |  | Show the current map's rating |

## Titan Minigames

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_te` |  | admin | `z` | Start a target elimination round |
| `sm_trivia` |  | admin | `z` | Start a trivia battle: sm_trivia [mode: 1 normal, 2 flash] |
| `sm_triviac` |  | admin | `z` | Load trivia questions of an OpenTDB category: sm_triviac <id> |

## Titan Modes

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_titanmode` |  | admin | `b` | Show the detected game mode, why, and its own contract objectives. |

## Titan Players

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_around` | `sm_near` | player |  | Show the players ranked around you |
| `sm_ev` | `sm_evt`, `sm_event`, `sm_events` | player |  | Browse events |
| `sm_fov` |  | player |  | Set your field of view on every server: !fov <number>, 0 = your game's own |
| `sm_h` | `sm_help`, `sm_helpmenu` | player |  | Open the help menu |
| `sm_ex` | `sm_exc`, `sm_exchange`, `sm_free`, `sm_freehat`, `sm_freehats`, `sm_freeitem`, `sm_freeitems`, `sm_freeunu`, `sm_freeunusual`, `sm_freeunusuals`, `sm_ge`, `sm_gem`, `sm_gems`, `sm_gemsexchange`, `sm_givemeall` | player |  | Gems and exchange information |
| `sm_afk` |  | player |  | Mark yourself AFK, or back again. |
| `sm_inbox` | `sm_mail`, `sm_noti`, `sm_notification`, `sm_notifications` | player |  | Open your website notifications |
| `sm_clearmotd` |  | player |  | Close the MOTD panel |
| `sm_toptime` | `sm_toptimes`, `sm_topplaytime`, `sm_mostactive` | player |  | Show the players with the most time played |
| `sm_p` | `sm_pro`, `sm_prof`, `sm_profile`, `sm_profiles` | player |  | View player profiles |
| `sm_pos` | `sm_position`, `sm_rank`, `sm_place`, `sm_xp`, `sm_exp`, `sm_level` | player |  | Show your rank |
| `sm_nr` | `sm_nrank` | player |  | Show your national rank |
| `sm_lb` | `sm_leaderboard`, `sm_leaderboards`, `sm_top`, `sm_top3`, `sm_top5`, `sm_top10`, `sm_top25`, `sm_top50`, `sm_top100`, `sm_top200`, `sm_top500` | player |  | Show the leaderboards |
| `sm_ntop` | `sm_nation`, `sm_nationtop`, `sm_national`, `sm_nationaltop`, `sm_topn`, `sm_topnation`, `sm_topnations` | player |  | Show the top nations |
| `sm_hud` | `sm_set`, `sm_setting`, `sm_settings`, `sm_titan` | player |  | Open the settings menu |
| `sm_td` | `sm_today` | player |  | Open the today menu |

## Titan Quests

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_rq` |  | player |  | Report the contract chosen in the !mycontracts menu: !rq <message> |
| `sm_cqr` |  | player |  | Cancel a contract report. |
| `sm_mycontracts` | `sm_q`, `sm_quest`, `sm_quests` | player |  | Show your contracts. |

## Titan Seasonal

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_spawnboss` |  | admin | `z` | Spawn a random boss where you stand |
| `sm_deleteboss` |  | admin | `b` | Remove every boss on the map |
| `sm_fh` |  | admin | `z` | Force a holiday: sm_fh <0-11> |
| `sm_adminmenu` |  | player |  | Admin menu |
| `sm_kickadmins` |  | player |  | Kick every admin |
| `sm_spawnhorde` |  | admin | `z` | Raise a zombie horde where you stand |
| `sm_spawnstatues` |  | admin | `z` | Spawn the soldier statues where you stand |
| `sm_spawnspells` |  | admin | `z` | Spawn rare spells where you stand |
| `sm_snow` | `sm_hidesnow`, `sm_togglesnow`, `sm_fog`, `sm_hidefog`, `sm_togglefog` | player |  | Toggle snow and fog |

## Titan Server

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_ga_chat` |  | server |  | Broadcast a chat message to everyone. |
| `sm_ga_center` |  | server |  | Broadcast a center message to everyone. |
| `sm_cmd` | `sm_cmds`, `sm_command`, `sm_commands` | player |  | Open the command reference. |
| `sm_edicts` |  | admin | `b` | Edicts in use, recently freed and free, and this map's peak. |
| `sm_fix` | `sm_stats` | player |  | Restore your weapon stats (before the round starts). |
| `sm_hug` |  | player |  | Hug a player. |
| `sm_kiss` |  | player |  | Kiss a player. |
| `sm_triggered` |  | player |  | Announce that you are triggered. |
| `sm_tilt` |  | player |  | Announce that you are tilted. |
| `sm_sus` |  | player |  | Call a player suspicious, or yourself: sm_sus [player] |
| `sm_melon` | `sm_water`, `sm_watermelon`, `sm_splash` | player |  | Splash a melon. |
| `sm_like` | `sm_liked`, `sm_likes` | player |  | Smash the like button. |
| `sm_pay` | `sm_res`, `sm_resp`, `sm_respect`, `sm_pr`, `sm_payrespect` | player |  | Press F to pay respects. |
| `sm_emo` | `sm_emoj`, `sm_emoji`, `sm_lenny` | player |  | Say a random emoticon. |
| `sm_bonkme` |  | player |  | sm_bonkme <time> <type 1-3> |
| `sm_stunme` |  | player |  | sm_stunme <time> |
| `sm_scareme` |  | player |  | sm_scareme <time> |
| `sm_civ` | `sm_civilian` | player |  | Strip all your weapons. |
| `sm_name` | `sm_myname`, `sm_changename` | player |  | sm_name <name> |
| `sm_stuck` |  | player |  | Join RED if you are stuck in spectator. |
| `sm_joinblu` | `sm_joinblue`, `sm_bwr` | player |  | How to play on BLU in MvM. |
| `sm_online` |  | player |  | Players online on every Titan server. |
| `sm_ds` | `sm_disc`, `sm_discord` | player |  | Join our Discord. |
| `sm_pu` | `sm_premium`, `sm_dl`, `sm_download`, `sm_downloads` | player |  | Open the downloads page. |
| `sm_forum` | `sm_forums` | player |  | Open the forums. |
| `sm_gr` | `sm_group`, `sm_steam`, `sm_steamg`, `sm_community` | player |  | Open the Steam group. |
| `sm_tiers` | `sm_ranks`, `sm_levels` | player |  | Open the levels table. |
| `sm_ma` | `sm_mahelp` | player |  | Machine Attacks help. |
| `sm_maps` |  | player |  | Open the maps center. |
| `sm_ad` | `sm_ads` | player |  | How to mute ads. |
| `sm_plus` | `sm_tplus`, `sm_don`, `sm_dono`, `sm_donate` | player |  | Get Titan+ at titan.tf/plus. |
| `sm_rule` | `sm_rules`, `sm_tos` | player |  | Open the rules. |
| `sm_server` |  | player |  | Open the server list. |
| `sm_sup` | `sm_support` | player |  | Open support. |
| `sm_web` | `sm_website` | player |  | Open the website. |
| `sm_key` | `sm_keys` | player |  | Key exchange. |
| `sm_slpacks` |  | player |  | Slender Fortress boss packs. |
| `sm_new` | `sm_news`, `sm_newspaper`, `sm_change` | player |  | Show the latest news. |
| `sm_seed` | `sm_seeds` | player |  | Ask for more players to join this server. |
| `sm_v` | `sm_version` | player |  | Show the running Titan build. |
| `sm_menu` | `sm_wel`, `sm_welc`, `sm_welcome` | player |  | Open the welcome panel. |

## Titan Store

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_buy` | `sm_shop` | player |  | Open the item shop |
| `sm_ss` | `sm_searchsh`, `sm_searchshop` | player |  | Search the item shop: sm_ss <text> |
| `sm_store_use` |  | admin | `z` | Debug: use an inventory item by id: sm_store_use <inventoryId> |
| `sm_cart` | `sm_shoppingcart` | player |  | Open website: Shopping Cart |
| `sm_card` | `sm_cards` | player |  | Open website: Trading Cards |
| `sm_collection` | `sm_collections` | player |  | Open website: Collection |
| `sm_luck` | `sm_lucky`, `sm_lot`, `sm_lottery` | player |  | Open website: Lottery |
| `sm_gift` | `sm_gifts`, `sm_send`, `sm_transfer` | player |  | Open website: Gifts |
| `sm_give` | `sm_giveaway`, `sm_giveaways` | player |  | Open website: Giveaways |
| `sm_bm` | `sm_dm`, `sm_market`, `sm_ls`, `sm_listings` | player |  | Open website: Marketplace |
| `sm_posts` | `sm_tradeposts` | player |  | Open website: Trade Posts |
| `sm_prom` | `sm_promo`, `sm_promotion`, `sm_promotions` | player |  | Open website: Promotions |

## Titan Supply

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_supplydrop` |  | admin | `z` | Spawn a supply drop where you stand |
| `sm_vault` |  | admin | `z` | Spawn a vault where you stand |
| `sm_supplychest` |  | admin | `z` | Spawn supply chests (first one where you stand) |
| `sm_supplyfaucet` |  | admin | `z` | sm_supplyfaucet [tier 0-7] - spawn a supply faucet where you stand (tier honoured on dev servers) |
| `sm_itemdrop` |  | admin | `z` | Spawn an item drop box where you stand |
| `sm_spawngems` |  | admin | `z` | Spawn gems where you stand |
| `sm_spawngold` |  | admin | `z` | Spawn gold where you stand |
| `sm_spawnbadges` |  | admin | `z` | Spawn XP badges where you stand |
| `sm_spawnxp` |  | admin | `z` | Spawn an XP vial where you stand |
| `sm_spawnoddities` |  | admin | `z` | Spawn random oddities (first one where you stand) |
| `sm_spawncrumpkins` |  | admin | `z` | Spawn crumpkins where you stand |
| `sm_destroydrop` |  | admin | `b` | Destroy the supply drop you are looking at |
| `sm_destroyvault` |  | admin | `b` | Destroy the vault you are looking at |
| `sm_spots` |  | admin | `b` |  |

## [TF2] Default Dance

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_defaultdance` | `sm_dd` | player |  | Does the Default Dance. |

## [TF2] SourcePets

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_pet` | `sm_pets` | player |  |  |
| `sm_petname` | `sm_petsname` | player |  |  |
| `sm_petstatus` |  | player |  |  |
| `sm_reloadpets` |  | admin | `z` |  |

## Smug dance

| Command | Aliases | Type | Flag | Description |
| --- | --- | --- | --- | --- |
| `sm_smug` |  | player |  | Does the Smug Dance. |
