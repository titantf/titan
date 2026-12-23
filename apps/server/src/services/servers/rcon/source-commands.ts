// What TF2 and SourceMod themselves understand, for the admin console box
// (titantf/titan#1477). Written by hand: the server has no way to list it for
// us. Debug tools, settings only a player's own game reads, and everything
// that holds a password or a key are left out. Our own commands and settings
// are generated from the plugin sources (titan-console.generated.json).
//
// One per line: `name <args> | what it does` for a command,
// `name | what it does | default | value value ...` for a setting. `switch`
// as its values means off (0) or on (1).

const TF2_COMMANDS = `
status | Map, players and their connection to the server
stats | Server load: CPU, traffic, uptime and players
users | Everyone on the server with their user id
ping | The ping of every player
maps <text> | Installed maps with this text in the name; * lists all
changelevel <map> | Changes to this map and keeps everyone connected
map <map> | Restarts the server on this map; players must reconnect
say <message> | Writes in the chat as the server
exec <file> | Runs a file from the cfg folder
kick <name> | Kicks a player by exact name
kickid <userid> [reason] | Kicks a player by user id or Steam id
kickall [reason] | Kicks everyone from the server
banid <minutes> <steamid> | Bans a Steam id on this server only; 0 is forever
removeid <steamid> | Lifts a ban made with banid
listid | Steam ids banned on this server
writeid | Saves the Steam id bans to cfg/banned_user.cfg
addip <minutes> <ip> | Bans an address on this server only; 0 is forever
removeip <ip> | Lifts a ban made with addip
listip | Addresses banned on this server
writeip | Saves the address bans to cfg/banned_ip.cfg
cvarlist [text] | Settings and commands that start with this text
find <text> | Settings and commands with this text in the name or help
help <cvar> | What a setting or command does
differences | Every setting that is not at its default
version | Build of the game the server runs
log <on/off> | Turns the server log file on or off
heartbeat | Tells the Steam server list about this server now
quit | Stops the server
exit | Stops the server
_restart | Stops the server so that it starts again
tv_record <file> | Starts a SourceTV recording
tv_stoprecord | Stops the SourceTV recording
tv_status | SourceTV: delay, viewers and recording
tv_msg <message> | Shows a message to SourceTV viewers
mp_scrambleteams | Scrambles the teams and restarts the round
mp_switchteams | Swaps the two teams and restarts the round
mp_forcewin [2 red/3 blue] | Ends the round with a win; needs sv_cheats 1
mp_tournament_restart | Restarts tournament mode
mp_disable_autokick <userid> | Never kicks this player for being idle
tf_bot_add [amount] [class] [red/blue] [easy/normal/hard/expert] | Adds bots
tf_bot_kick <name/all> | Kicks a bot, or all of them
tf_bot_kill <name/all> | Kills a bot, or all of them
tf_mvm_popfile [mission] | Loads an MvM mission and restarts it; alone it prints the current one
tf_mvm_jump_to_wave <wave> | Goes to this MvM wave; needs sv_cheats 1
tf_mvm_force_victory | Wins the current MvM mission; needs sv_cheats 1
tf_workshop_map_sync <id> | Downloads and follows a Steam Workshop map
tf_workshop_map_status | Workshop maps on this server and their state
tf_workshop_refresh | Looks for updates of the Workshop maps now
meta list | Metamod plugins that are loaded
meta version | Version of Metamod
sm plugins list | SourceMod plugins that are loaded
sm plugins info <plugin> | Version, author and state of a plugin
sm plugins load <plugin> | Loads a plugin
sm plugins reload <plugin> | Stops a plugin and loads it again
sm plugins unload <plugin> | Stops a plugin until the next map
sm plugins refresh | Loads new plugins and reloads changed ones
sm exts list | SourceMod extensions that are loaded
sm cvars <plugin> | Settings of a plugin
sm cmds <plugin> | Commands of a plugin
sm version | Version of SourceMod
`;

const TF2_SETTINGS = `
hostname | Name of the server in the server list |
sv_tags | Words the server list filters on |
sv_cheats | Allows cheat commands for everyone | 0 | switch
sv_gravity | How strong gravity is | 800 | 100 200 400 800
sv_airaccelerate | How fast players change direction in the air | 10 | 10 100 150 1000
sv_accelerate | How fast players speed up on the ground | 7
sv_friction | Grip of the ground; low is ice | 4 | 1 2 4
sv_maxspeed | Top speed of any player | 320
sv_maxvelocity | Top speed of anything that moves | 3500
sv_stepsize | Highest step players walk up without a jump | 18
sv_alltalk | Both teams hear each other's voice | 0 | switch
sv_voiceenable | Voice chat works | 1 | switch
sv_footsteps | Players make footstep sounds | 1 | switch
sv_pausable | Players may pause the game | 0 | switch
sv_lan | Local network only: no Steam accounts, no server list | 0 | switch
sv_pure | Which own game files players may use | 0 | -1 0 1 2
sv_consistency | Checks important game files of players | 1 | switch
sv_allowdownload | Players may download custom files | 1 | switch
sv_allowupload | Players may upload their sprays | 1 | switch
sv_downloadurl | Web address for fast downloads of maps |
sv_visiblemaxplayers | Player slots the server list shows; -1 is all | -1
sv_region | Region in the server list; 255 is the world | -1
sv_timeout | Seconds without an answer before a player is dropped | 65
sv_hibernate_when_empty | An empty server sleeps to save power | 1 | switch
sv_mincmdrate | Lowest update rate from players | 10
sv_maxcmdrate | Highest update rate from players | 66
sv_minupdaterate | Lowest update rate to players | 10
sv_maxupdaterate | Highest update rate to players | 66
sv_minrate | Lowest bytes per second to each player | 3500
sv_maxrate | Highest bytes per second to each player; 0 is no limit | 0
sv_noclipspeed | Speed of flying through walls | 5
sv_specspeed | Speed of free-flying spectators | 3
sv_skyname | Sky of the map | sky_urb01
sv_logecho | Prints log lines in the console | 1 | switch
sv_logbans | Writes bans in the server log | 0 | switch
sv_allow_votes | Players may call votes | 1 | switch
sv_vote_timer_duration | Seconds a vote stays open | 15
sv_vote_creation_timer | Seconds before the same player can call another vote | 150
sv_vote_failure_timer | Seconds before a failed vote can be called again | 300
sv_vote_quorum_ratio | Share of players that must vote | 0.6
sv_vote_allow_spectators | Spectators may vote | 0 | switch
sv_vote_issue_kick_allowed | Players may vote to kick someone | 0 | switch
sv_vote_issue_kick_allowed_mvm | Players may vote to kick someone in MvM | 1 | switch
sv_vote_kick_ban_duration | Minutes a kicked player stays out | 20
sv_vote_issue_restart_game_allowed | Players may vote to restart | 0 | switch
sv_vote_issue_changelevel_allowed | Players may vote for a new map now | 0 | switch
sv_vote_issue_nextlevel_allowed | Players may vote for the next map | 1 | switch
sv_vote_issue_extendlevel_allowed | Players may vote to extend the map | 1 | switch
sv_vote_issue_scramble_teams_allowed | Players may vote to scramble teams | 1 | switch
sv_vote_issue_autobalance_allowed | Players may vote on team balance | 0 | switch
sv_vote_issue_classlimits_allowed | Players may vote on class limits | 0 | switch
sv_vote_issue_mvm_challenge_allowed | Players may vote for an MvM mission | 1 | switch
mp_timelimit | Minutes a map lasts; 0 is no limit | 0 | 0 20 30 45 60
mp_maxrounds | Rounds before the map changes; 0 is no limit | 0
mp_winlimit | Wins before the map changes; 0 is no limit | 0
mp_windifference | Lead that ends the match; 0 is off | 0
mp_fraglimit | Kills that end the map; 0 is no limit | 0
mp_chattime | Seconds to chat after the map ends | 10
mp_bonusroundtime | Seconds the winners can hunt the losers | 15
mp_restartgame | Restarts the game after this many seconds | 0 | 1 5 10
mp_restartgame_immediate | Restarts the game right away | 0 | 1
mp_waitingforplayers_time | Seconds of waiting before the first round | 0
mp_waitingforplayers_cancel | Ends the wait for players | 0 | 1
mp_waitingforplayers_restart | Starts the wait for players again | 0 | 1
mp_respawnwavetime | Seconds between respawn waves | 10
mp_disable_respawn_times | Everyone respawns at once | 0 | switch
mp_autoteambalance | Evens the teams on its own | 1 | 0 1 2
mp_teams_unbalance_limit | How many more players one team may have; 0 is off | 1
mp_forceautoteam | Puts players in a team when they join | 0 | switch
mp_humans_must_join_team | The team players must join | any | any red blue spectator
mp_scrambleteams_auto | Scrambles the teams after a big win | 1 | switch
mp_scrambleteams_auto_windifference | Lead that scrambles the teams | 2
mp_stalemate_enable | Sudden death when time runs out | 0 | switch
mp_stalemate_timelimit | Seconds of sudden death | 240
mp_stalemate_meleeonly | Only melee in sudden death | 0 | switch
mp_match_end_at_timelimit | The map ends on time, in the middle of a round too | 0 | switch
mp_friendlyfire | Players can hurt their own team | 0 | switch
mp_falldamage | Fall damage | 0 | switch
mp_forcecamera | Whom dead players may watch | 0 | 0 1 2
mp_fadetoblack | Black screen while dead | 0 | switch
mp_allowspectators | Players may spectate | 1 | switch
mp_idledealmethod | What happens to idle players: 0 nothing, 1 spectator, 2 kick | 1 | 0 1 2
mp_idlemaxtime | Minutes before a player counts as idle | 3
mp_flashlight | Players may use the flashlight | 1 | switch
mp_highlander | One player of each class per team | 0 | switch
mp_tournament | Tournament mode: teams ready up | 0 | switch
mp_tournament_stopwatch | Stopwatch on attack and defend maps | 1 | switch
mp_tournament_readymode | Each player readies up, not the team | 0 | switch
mp_tournament_whitelist | File with the items allowed in tournament mode | item_whitelist.txt
nextlevel | The map after this one |
mapcyclefile | File with the maps in rotation | mapcycle.txt
tf_weapon_criticals | Random crits | 1 | switch
tf_weapon_criticals_melee | Random melee crits: 0 off, 1 like other weapons, 2 always on | 1 | 0 1 2
tf_damage_disablespread | No random damage spread | 1 | switch
tf_use_fixed_weaponspreads | Shotguns hit in a fixed pattern | 0 | switch
tf_playergib | Players break into pieces: 0 never, 1 normal, 2 always | 1 | 0 1 2
tf_spec_xray | Spectators see players through walls | 1 | 0 1 2
tf_spawn_glows_duration | Seconds teammates glow after a spawn | 10
tf_overtime_nag | The announcer keeps saying overtime | 0 | switch
tf_ctf_bonus_time | Seconds of crits after a capture | 10
tf_flag_caps_per_round | Captures that win a round; 0 is no limit | 3
tf_flag_return_on_touch | Touching your dropped flag returns it | 0 | switch
tf_medieval | Medieval mode, from the next map | 0 | switch
tf_medieval_autorp | Chat in Medieval mode sounds like a play | 1 | switch
tf_forced_holiday | Holiday the game thinks it is; 0 is by date | 0
tf_birthday | Birthday mode | 0 | switch
tf_spells_enabled | Players can pick up spells | 0 | switch
tf_powerup_mode | Mannpower powerups on any map | 0 | switch
tf_grapplinghook_enable | Everyone can use the grappling hook | 0 | switch
tf_allow_player_use | Players can press buttons with the use key | 0 | switch
tf_allow_taunt_switch | Weapons can be switched during a taunt | 0 | 0 1 2
tf_allow_player_name_change | Players may change their name | 1 | switch
tf_gravetalk | Dead players can talk to living ones | 1 | switch
tf_avoidteammates_pushaway | Teammates push each other apart | 1 | switch
tf_allow_server_hibernation | An empty server sleeps | 1 | switch
tf_classlimit | Players of each class per team; 0 is no limit | 0
tf_tournament_classlimit_scout | Scouts per team in tournament mode; -1 is no limit | -1
tf_tournament_classlimit_soldier | Soldiers per team in tournament mode; -1 is no limit | -1
tf_tournament_classlimit_pyro | Pyros per team in tournament mode; -1 is no limit | -1
tf_tournament_classlimit_demoman | Demomen per team in tournament mode; -1 is no limit | -1
tf_tournament_classlimit_heavy | Heavies per team in tournament mode; -1 is no limit | -1
tf_tournament_classlimit_engineer | Engineers per team in tournament mode; -1 is no limit | -1
tf_tournament_classlimit_medic | Medics per team in tournament mode; -1 is no limit | -1
tf_tournament_classlimit_sniper | Snipers per team in tournament mode; -1 is no limit | -1
tf_tournament_classlimit_spy | Spies per team in tournament mode; -1 is no limit | -1
tf_arena_use_queue | Arena: extra players wait for their turn | 1 | switch
tf_arena_first_blood | Arena: crits for the first kill | 1 | switch
tf_arena_max_streak | Arena: wins in a row before teams scramble | 3
tf_arena_preround_time | Arena: seconds before the round starts | 10
tf_bot_quota | Bots the server keeps on | 0
tf_bot_quota_mode | How bots are counted | normal | normal fill match
tf_bot_difficulty | Skill of bots: 0 easy to 3 expert | 1 | 0 1 2 3
tf_bot_force_class | Class every bot plays; empty is any | | scout soldier pyro demoman heavyweapons engineer medic sniper spy
tf_bot_join_after_player | Bots wait for the first player | 1 | switch
tf_bot_auto_vacate | Bots leave when players need the slot | 1 | switch
tf_bot_keep_class_after_death | Bots stay the same class | 0 | switch
tf_bot_melee_only | Bots use only melee weapons | 0 | switch
tf_bot_taunt_victim_chance | Chance in percent that a bot taunts after a kill | 20
tf_mvm_defenders_team_size | Players on the MvM defending team | 6
tf_mvm_max_connected_players | Players who can join an MvM server | 10
tf_mvm_min_players_to_start | Players needed to start an MvM wave | 3
tf_mvm_missioncyclefile | File with the MvM missions in rotation | tf_mvm_missioncycle.res
tf_mvm_victory_reset_time | Seconds after an MvM win before the next mission | 60
tf_mvm_disconnect_on_victory | Everyone is sent home after an MvM win | 0 | switch
tv_enable | SourceTV is on, from the next map | 0 | switch
tv_delay | Seconds SourceTV runs behind the game | 30
tv_autorecord | Records every map with SourceTV | 0 | switch
tv_title | Name viewers see in SourceTV | SourceTV
tv_maxclients | Most viewers on SourceTV | 128
`;

/**
 * SourceMod plugins that are not ours; `# file` starts the commands of one,
 * `# other` those whose file name differs between servers.
 */
const SOURCEMOD = `
# admin-flatfile
sm_reloadadmins | Reads the admin list again
# basechat
sm_say <message> | Message to everyone in the chat
sm_csay <message> | Message to everyone in the middle of the screen
sm_dsay [colour] <message> | Message to everyone as big text with an icon
sm_hsay <message> | Message to everyone as a hint
sm_tsay [colour] <message> | Message to everyone at the top left
sm_msay <message> | Message to everyone in a panel
sm_chat <message> | Message to admins only
sm_psay <player> <message> | Private message to one player
# basecomm
sm_mute <player> | Turns off a player's voice
sm_unmute <player> | Turns a player's voice on again
sm_gag <player> | Stops a player from writing in the chat
sm_ungag <player> | Lets a player write in the chat again
sm_silence <player> | Turns off a player's voice and chat
sm_unsilence <player> | Turns a player's voice and chat on again
# basecommands
sm_kick <player> [reason] | Kicks a player
sm_map <map> | Changes the map
sm_rcon <command> | Runs a command as the server
sm_cvar <cvar> [value] | Shows or changes a setting, protected ones too
sm_resetcvar <cvar> | Puts a setting back to its default
sm_execcfg <file> | Runs a file from the cfg folder
sm_who [player] | Which admin rights players have
sm_cancelvote | Stops the vote that is running
# basevotes
sm_votemap <map> [map2] [map3] | Vote for a map
sm_votekick <player> [reason] | Vote to kick a player
sm_vote <question> [answer1] [answer2] | Vote with your own question
# clientprefs
sm_cookies [name] [value] | Settings players saved on this server
# funcommands
sm_beacon <player> [0/1] | Pings a player's place for everyone
sm_timebomb <player> [0/1] | Turns a player into a time bomb
sm_burn <player> [seconds] | Sets a player on fire
sm_firebomb <player> [0/1] | Turns a player into a fire bomb
sm_freeze <player> [seconds] | Freezes a player
sm_freezebomb <player> [0/1] | Turns a player into a freeze bomb
sm_gravity <player> [multiplier] | Changes a player's gravity; 1 is normal
sm_blind <player> [amount 0-255] | Darkens a player's screen; 0 stops
sm_drug <player> [0/1] | Makes a player's view swing
sm_noclip <player> | Lets a player fly through walls
# funvotes
sm_votealltalk | Vote on voice chat between the teams
sm_votegravity <amount> [amount2] | Vote on gravity
sm_voteff | Vote on friendly fire
sm_voteslay <player> | Vote to kill a player
sm_voteburn <player> | Vote to set a player on fire
# nextmap
sm_maphistory | The last maps and how they ended
sm_setnextmap <map> | Chooses the next map
listmaps | Maps in rotation
# playercommands
sm_slap <player> [damage] | Slaps a player
sm_slay <player> | Kills a player
sm_rename <player> <newname> | Changes a player's name
# sounds
sm_play <player> <file> | Plays a sound for a player
# other
sm_edictcount | How many of the engine's 2048 entity slots are used
sm_spewedicts | What uses the engine's entity slots
sm_sprayban <player> | Stops a player from spraying
sm_sprayunban <player> | Lets a player spray again
sm_spraybans | Players on the server who can't spray
sm_removeallsprays | Removes every spray on the map
sm_trade_gag <player> | Stops a player from using the trade chat
sm_trade_ungag <player> | Lets a player use the trade chat again
sm_stac_checkall | Anti-cheat: checks everyone on the server now
sm_stac_detections | Anti-cheat: what it found on players here
sm_stac_getauth <player> | Anti-cheat: the Steam id of a player
sm_bhats_reloadconfig | Reads the building hats file again
`;

export interface SourceCommand {
	args: string;
	/** null for a command. */
	defaultValue: string | null;
	description: string;
	name: string;
	/** Plugin file without `.smx`; null for the game or an unknown file. */
	plugin: string | null;
	values: string[];
}

const SPACE_RE = /\s+/;
/** Where the arguments of a command line start. */
const ARGS_RE = /\s(?=[<[])/;

const cellsOf = (line: string) => line.split("|").map((cell) => cell.trim());

/** `log <on/off>` holds no `|`, so a line always splits in the same cells. */
function commandOf(line: string, plugin: string | null): SourceCommand {
	const [call = "", description = ""] = cellsOf(line);
	const at = call.search(ARGS_RE);
	return {
		args: at < 0 ? "" : call.slice(at + 1),
		defaultValue: null,
		description,
		name: at < 0 ? call : call.slice(0, at),
		plugin,
		values: [],
	};
}

function settingOf(line: string): SourceCommand {
	const [name = "", description = "", defaultValue = "", values = ""] =
		cellsOf(line);
	return {
		args: "",
		defaultValue,
		description,
		name,
		plugin: null,
		values:
			values === "switch" ? ["0", "1"] : values.split(SPACE_RE).filter(Boolean),
	};
}

const linesOf = (text: string) => text.trim().split("\n");

function sourcemodCommands(): SourceCommand[] {
	let plugin: string | null = null;
	const commands: SourceCommand[] = [];
	for (const line of linesOf(SOURCEMOD)) {
		if (line.startsWith("# ")) {
			plugin = line === "# other" ? null : line.slice(2);
		} else {
			commands.push(commandOf(line, plugin));
		}
	}
	return commands;
}

/** Commands and settings of the game. */
export const TF2_CONSOLE: SourceCommand[] = [
	...linesOf(TF2_COMMANDS).map((line) => commandOf(line, null)),
	...linesOf(TF2_SETTINGS).map(settingOf),
];

/** Commands of the plugins that come with SourceMod. */
export const SOURCEMOD_CONSOLE: SourceCommand[] = sourcemodCommands();
