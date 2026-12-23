// titan-chat: the rotating chat tips (#1157, #185), shown by tips.sp one every
// 180 s to players with the `tips` setting. Pure data.
//
// Text: "Tip | " is put in front; a pair of backticks marks a command or link
// (blue), the rest is white. No double quotes inside a tip.
//
// Tags at the start of a tip pick where it shows:
//   Mode tags, any one of them is enough (none: every server):
//     {{MVM}}   MvM maps (mvm_) and Attack on Teufort
//     {{AOT}}   Attack on Teufort        {{MA}}   Machine Attacks maps (mvm_ma_)
//     {{SF2}}   Slender Fortress         {{x10}}  server type with x10
//     {{MINI}}  minigame servers (Minigames, TF2 Ware, Wario Ware, Slide)
//     {{REG}}   every other server: not MvM, not a minigame server
//   Conditions, each must hold:
//     {{cmd:<name>}}       the command exists here (its plugin is loaded)
//     {{map:<text>}}       the map name has <text>
//     {{date:MMDD-MMDD}}   server date in that window (may wrap the new year)
//     {{open:<key>}}       the site takes applications for that position now
//                          (keys: bootstrap section `applications`)
// Launcher tips (#1441) name only what Titan Launcher installs (its content
// packs and apps/desktop/src-tauri/src/content/mods/catalog.rs) and end with
// /launcher. The Machine Attacks one is in the list once for every server and
// again with {{MA}}, so it comes round more often there.
// Special entries: %PROGRESS% (level bar), %DOWNLOADS% / %MOTD% (client cvar
// checks), %PLAYERS% (players online), %DISCORD% (Discord counts), %ARCADE%
// (the next bounty or casino tip, tips_arcade.sp).
// Every command here is registered in the repo (docs/game/server-commands.txt)
// or gated by {{cmd:}}; every number is from the player docs.

char g_sTips[][] =
{
	"%PROGRESS%",
	"New here? Type `/help` and pick Start here. `/cmd` lists every command.",
	"Type `/today` for your contracts, news and new shop items in one menu.",
	"{{MVM}}{{cmd:sm_mission}}Type `/mission` between waves to vote for another mission, sorted by difficulty: Normal, Intermediate, Advanced, Expert and 666.",
	"{{MVM}}{{map:mvm_}}{{cmd:sm_rtv}}Want another map? Type `/mission` and pick Another map to nominate one or call the map vote.",
	"{{MINI}}Minigame maps use custom content. Allow all custom files in Options > Multiplayer.",
	"{{REG}}{{MINI}}Servers with fewer than 5 players give everyone +50% XP. Type `/seed` to ask Discord for more players.",
	"Every Friday is Double XP. Put `titan.tf` in your name on Fridays for +200% more.",
	"%ARCADE%",
	"From 00:00 to 08:59 server time you earn +400% XP: Twilight hours.",
	"{{MVM}}Robots scale with your team: 6 defenders play a mission as designed, fewer make robots weaker and waves smaller, more give robots more health.",
	"{{cmd:sm_legends}}Seven Legends wake one by one as giant boss robots. Everything you do on any Titan server helps beat the one at the front: `titan.tf/return-of-the-legends`",
	"{{MINI}}Rate this map from 1 to 5 stars with `/rate`, and see its score with `/rating`.",
	"Supply drops can land every 30 to 40 minutes with 6 or more players. Shoot one open for gems, XP and runes. Hold M2 + M3 to look at it.",
	"%DOWNLOADS%",
	"Stay on one server to supercharge your XP: +125% after 30 minutes, up to +800% after 6 hours.",
	"{{MA}}Playing Machine Attacks? Titan Launcher installs its maps ahead of time. Type `/launcher` to get it.",
	"Type `/boosts` to see every XP boost you have right now.",
	"{{MVM}}{{cmd:sm_autoupgrade}}Auto-upgrade spends your MvM cash on your class's upgrades for you. Type `/autoupgrade` to turn it on or off.",
	"{{MVM}}{{cmd:sm_voterestart}}Wave glitched? Type `/voterestart` to vote to restart it.",
	"{{REG}}{{MINI}}Team Contracts start on their own during a match. Finish one with your team to earn a reward for everyone who helped.",
	"Complete campaign contracts while you play. Every live set counts on its own, there is nothing to accept. See them with `/challenges`.",
	"Take a contract from the ConTracker with `/contracts`, finish its tasks before time runs out, then turn it in for rewards.",
	"%PLAYERS%",
	"Contracts restock every day at 00:00 UTC, first come, first served. See them at `titan.tf/contracts`.",
	"{{MVM}}{{cmd:sm_mission}}Want something different? Pick Escort, Raid, Demolition or Civilian in `/mission` where the map allows it.",
	"{{MINI}}Want another minigame or mode? `/hop` lists every Titan server by mode and region.",
	"You get a new daily contract every 3 hours, up to 5 at once. Type `/quests` to see them.",
	"Contract rewards also level up your `/battlepass`. There is nothing to buy.",
	"{{date:1201-1225}}Play 30 minutes today on any Titan server, then open today's advent calendar door at `titan.tf/advent`. Door 25 holds a month of Titan+.",
	"%MOTD%",
	"Supply chests land every 25 to 30 minutes with 6 or more players. Look at one and hold [RELOAD] for 5 seconds to search it for a fragment, 20 XP and a rune.",
	"{{MVM}}{{cmd:sm_ready}}Type `/ready` to vote for readying everyone up, for one wave or for the whole map.",
	"{{cmd:sm_legends}}Vote Bounty or Rally for each awake Legend at `titan.tf/return-of-the-legends` within 24 hours of it waking.",
	"{{MVM}}Long upgrade lists? Titan Launcher installs the Enhanced MvM Upgrade HUD, which has room for them. Type `/launcher` to get it.",
	"Breaking a supply faucet pays XP to your whole team. Hold [RELOAD] on it: the bigger it is, the longer it takes and the more it pays.",
	"{{REG}}One hit on a supply drop counts for at most 100 damage, so get the whole server shooting.",
	"Gems and XP badges vanish 30 seconds after they drop. Walk over them fast.",
	"{{open:cardDesigner}}Card designers wanted: draw a card for the Series 7 trading card deck and get your name on it. Apply at `titan.tf/apply?position=card-designer`.",
	"%DISCORD%",
	"{{MA}}Playing Machine Attacks? Titan Launcher installs its maps ahead of time. Type `/launcher` to get it.",
	"Every 20 minutes you get a roll for a free item: 1 in 30, or 1 in 20 on weekends.",
	"{{MVM}}Headshots with any hitscan weapon deal critical damage to robots.",
	"{{MVM}}{{cmd:sm_wave}}Type `/wave (number)` to vote to skip to a wave.",
	"Use a consumable with `/c (1-8)`, or bind a key to `sm_c 1` for slot 1.",
	"{{MVM}}{{cmd:sm_upgradeorder}}Type `/upgradeorder` to choose what auto-upgrade buys first for each class: weapons, body, canteen or single upgrades.",
	"Type `/cheats` to see your active cheat codes and this server's shared code. Buy codes with gems at `titan.tf/gems`.",
	"Spend your credits in the `/shop`, or search it with `/ss (name)`. Check your wallet with `/bal`.",
	"%ARCADE%",
	"{{MVM}}{{AOT}}{{cmd:sm_legends}}Every MvM and Attack on Teufort server hits the same Legend health pool. Deal 1,000 damage to one for Bronze (250 XP), up to Australium at 150,000.",
	"{{REG}}{{MINI}}{{cmd:sm_te}}In Target Elimination, kill the other team's target first and everyone on your team gets $1 to $20.",
	"Open your backpack with `/inv`, your loadout with `/loadout`, and switch presets with `/preset (A-H)`.",
	"Playing Machine Attacks? Titan Launcher installs its maps ahead of time. Type `/launcher` to get it.",
	"Type `/chests` to see your unopened chests.",
	"Type `/trade` to send a trade request to a player on this server.",
	"%PROGRESS%",
	"Type `/profile` to look up anyone on the server, or find players at `titan.tf/profiles`.",
	"{{MVM}}Fewer than 3 players on MvM? Everyone gets +50% XP. Type `/seed` to call for backup on Discord.",
	"Titan Launcher installs our custom item sounds, models and materials before you join. Type `/launcher` to get it.",
	"{{map:cp_orange_}}MONOCULUS or Merasmus can appear on Orange maps with 5 or more players. Every boss kill gives everyone 300 XP.",
	"Reach level 150 to rebirth for a permanent career XP boost, up to 3x. Type `/rebirth` or visit `titan.tf/rebirth`.",
	"Type `/rank` for your level and rank, `/top` for the leaderboards, `/around` for the players near you.",
	"{{cmd:sm_sidequest}}Team contracts ask your team to escort, protect, defend, destroy or capture before the clock runs out. A failed one never costs the round.",
	"%DOWNLOADS%",
	"{{MVM}}Missing robot icons or MvM sounds? Allow all custom files in Options > Multiplayer, or let Titan Launcher install them. Type `/launcher` to get it.",
	"Water, plant and harvest your Titan Farm for credits and XP with `/farm`. You get 1 drip every 4 minutes, up to 50.",
	"{{MA}}Playing Machine Attacks? Titan Launcher installs its maps ahead of time. Type `/launcher` to get it.",
	"Collect free gems at `titan.tf/dailies`: 10 gems a day just for visiting the website.",
	"Type `/hop` to jump to another Titan server, by region or by mode.",
	"{{REG}}Today's daily raid mode gives +200% XP and +1 gem per gem drop. Find it at `titan.tf/servers`.",
	"Type `/events` to browse events, and `/news` for the latest news.",
	"{{date:1125-0105}}Type `/snow` to turn snow and fog on or off for you.",
	"%ARCADE%",
	"{{MA}}Type `/ma` for Machine Attacks help.",
	"{{MVM}}{{AOT}}{{cmd:sm_stuck}}Stuck in spectator? Type `/stuck` to join RED.",
	"{{REG}}Some maps have oddities at fixed spots every round. Collect one for 250 XP.",
	"{{map:tfdb_}}{{cmd:sm_dtop}}Type `/dtop` to see the top Dodgeball players.",
	"%PLAYERS%",
	"Titan+ unlocks perks like a custom chat tag and trails. Type `/plus` or visit `titan.tf/plus`.",
	"Titan+ members set a chat tag with `/tag` and its colour with `/tcolor`.",
	"Want a clean, minimal HUD? Titan Launcher installs mysthud for you. Type `/launcher` to get it.",
	"Pick the title you show with `/titles`.",
	"Change your look with `/skins`, switch view with `/tp` and `/fp`, or turn into a `/zombie`.",
	"Open the voice line menu with `/speak`, or the chat bubble menu with `/cb`.",
	"Open the taunt menu with `/taunt`, or freeze a pose with `/pose`.",
	"%MOTD%",
	"Hide particle effects with `/eff`, and set the volume of Titan sounds with `/vol (0-100)`.",
	"Set your field of view on every Titan server with `/fov (number)`.",
	"{{MA}}Playing Machine Attacks? Titan Launcher installs its maps ahead of time. Type `/launcher` to get it.",
	"Tune into the `/radio` for game classics. Set its volume with `/radiovol`.",
	"{{open:cardDesigner}}Card designers wanted: draw a card for the Series 7 trading card deck and get your name on it. Apply at `titan.tf/apply?position=card-designer`.",
	"Talk to every Titan server at once with `/gc (message)`.",
	"{{cmd:sm_pets}}Type `/pets` to adopt a cute companion.",
	"{{cmd:sm_smug}}Type `/smug` to do the Smug Dance. You can walk while it plays; attacking ends it.",
	"{{cmd:sm_dd}}Type `/dd` to do the Default Dance.",
	"{{cmd:sm_bhop_enabled}}Bunny hopping is your choice: type `/bhop` to turn it off or on, or set it in `/settings`.",
	"%DISCORD%",
	"Type `/discord` to join our Discord for news, events and seed calls.",
	"Found a bug? Type `/report`, pick a category, and you get a ticket link.",
	"{{cmd:sm_calladmin}}Someone breaking the rules? Type `/calladmin` to alert staff. Read the rules with `/rules`.",
	"Type `/settings` to change your preferences, including these tips.",
	"Type `/inbox` to read your website notifications.",
	"{{date:1001-1107}}{{REG}}Halloween: crumpkins give you crits for a few seconds, and rare spells appear every 3 to 5 minutes with 4 or more players.",
	"{{date:0408-0531}}{{REG}}Taunt within 10 metres of a soldier statue to pay tribute to Rick May.",
	"{{date:0401-0408}}April Fools: the supply drop is a bomb. Destroy it within 5 minutes or it explodes.",
	"Can't close a menu? Type `bind 0 slot10` in console.",
	"Sound broken? Type `snd_restart` in console. Seeing ERROR models? Verify your game files in Steam.",
	"Crashing often? Follow the guide at `titan.tf/crash`.",
	"{{SF2}}Type `/slpacks` to see the Slender Fortress boss packs.",
	"{{SF2}}{{cmd:sm_bots}}Type `/bots` to vote to turn bots on or off.",
	"{{SF2}}{{cmd:sm_pack}}Type `/pack (number)` to vote for the next boss pack.",
	"{{SF2}}Type `mat_supportflashlight 1` in console for a realistic flashlight.",
	"%ARCADE%"
};
