/**
 * Files an admin's plugin upload may never replace: Titan's own plugins and
 * SourceMod's. The release workflows, the plugin updater and setup.sh write
 * them, so an upload would be overwritten or would take a server down.
 *
 * `game/server/plugin_uploads.py` refuses the plugins on the server as well.
 * `plugin-upload-paths.test.ts` compares {@link LOCKED_PLUGINS} with the lists
 * those tools use.
 */

const SPACES_RE = /\s+/;
const SMX_TAIL_RE = /\.smx$/;

const words = (text: string): ReadonlySet<string> =>
	new Set(text.trim().split(SPACES_RE));

/** Plugin names without `.smx`, lowercase. Every `titan*` and `umc-*` name is locked too. */
export const LOCKED_PLUGINS = words(`
	achievement_strange addcond amplifier arena_classwars bowling brofist
	buildinghats cash change-class-on-kill customvotes deathrun-rebalance
	default-dance engipads extendmap ffa freerun gamevoting headshots infection
	ma-weapon-bans map-downloads mvm_classwars mvm_headshots mvm_jumptowave
	mvm_restart_wave mvm_speedmode pets_tf2 pose preventnsfwsprays qswf resize-mod
	resize-projectiles respawn rockthevote sandbox-limits sandbox-noupdater server-refresh sf2
	sm_dev_cmds smugdance steamtools-noop sudden-death teleport-on-kill tf2_drivablevehicles
	tf2attributes tf2x10 tf2x100 tf2x1000 tf2x10_redonly totalmayhem tpa tradechat
	translationhook unrestricted_fov votemute vshbots_move
	auto_steam_update autorecorder autoreload calladmin clientprefs discord
	givebotscosmetics givebotsweapons idlesystem maprate nativevotes spec
	supersapper supersprayhandler tf2spafixer tf_econ_data updater voicepitch
	workshopbrowserstrip zombiemod
	admin-flatfile admin-sql-prefetch admin-sql-threaded adminhelp adminmenu
	antiflood basebans basechat basecomm basecommands basetriggers basevotes
	funcommands funvotes mapchooser nextmap nominations playercommands
	randomcycle reservedslots sounds sql-admin-manager
	aot as-microtf2 blockweapons_ma freak_fortress_2 jse_tracker mannvsmann
	randomizer rtd stac tf2utils tfgungame
`);

/** Names right under `gamedata/`, without `.txt`. */
const LOCKED_GAMEDATA = words(`
	cbasenpc command_buffer.games core.games custom equipwearable ff2
	funcommands.games give.bots.cosmetics give.bots.weapons jse.buildings
	jse.regen jse.scores mannvsmann microtf2 randomizer royale scp_sf
	sdkhooks.games sdktools.games sendproxy sf2 szf tank tf2-comp-fixes.games
	tf2-roundend.games tf2.attributes tf2.econ_data tf2.infiniteammo tf2.items
	tf2.titan tf2gungame tf2items.randomizer tfgo the.hidden.mod.redux
	thriller.plugin translationhook
`);

/** Phrase files without `.phrases.txt`, in every language folder; a server has them. */
export const LOCKED_PHRASES = words(`
	adminmenu antiflood basebans basecomm basetriggers basevotes calladmin
	clientprefs common core customvotes funcommands funvotes gamevoting goomba
	mapchooser nativevotes nextmap nominations playercommands reservedslots
	rockthevote sf2 sounds sqladmins ssh tradechat ultimate-mapchooser
`);

/** Names right under `configs/`, folders and files. */
const LOCKED_CONFIGS = words(`
	admin_groups.cfg admin_levels.cfg admin_overrides.cfg admins.cfg
	admins_simple.ini adminmenu_cfgs.txt adminmenu_custom.txt
	adminmenu_grouping.txt adminmenu_maplist.ini adminmenu_sorting.txt
	banreasons.txt buildinghats.cfg chat_processor.cfg cleaner.cfg colorvariables
	core.cfg databases.cfg dbi discord.cfg freak_fortress_2 geoip gvreasons.txt
	languages.cfg maplists.cfg metamod mvm-challenges pets.cfg ripext
	sb_weapons.cfg sf2 sm_textcolors.cfg sql-init-scripts strange_config.txt tf2projectiles
	trails-colors.cfg
`);

const LOCKED_DATA = words("freak_fortress_2 sqlite");

const TITAN = "Titan's releases manage this file";
/** The weapon lists: `x10.`, `x100.` and `x1000.` */
const LOCKED_CONFIG_PREFIX_RE = /^x10{1,3}\./;
const TXT_RE = /\.txt$/;
const PHRASES_RE = /(?:\.phrases)?\.txt$/;

/** True for a plugin only Titan's releases may change; `name` may end in `.smx`. */
export function isLockedPlugin(name: string): boolean {
	const plain = name.toLowerCase().replace(SMX_TAIL_RE, "");
	return (
		plain.startsWith("titan") ||
		plain.startsWith("umc-") ||
		LOCKED_PLUGINS.has(plain)
	);
}

function isLocked(root: string, rest: readonly string[]): boolean {
	const first = rest[0] ?? "";
	const last = rest.at(-1) ?? "";
	if (first.startsWith("titan") || last.startsWith("titan")) {
		return true;
	}
	switch (root) {
		case "plugins":
			return isLockedPlugin(last);
		case "gamedata":
			return (
				first.startsWith("sm-") ||
				LOCKED_GAMEDATA.has(first.replace(TXT_RE, ""))
			);
		case "translations":
			return LOCKED_PHRASES.has(last.replace(PHRASES_RE, ""));
		case "configs":
			return LOCKED_CONFIG_PREFIX_RE.test(first) || LOCKED_CONFIGS.has(first);
		case "data":
			return LOCKED_DATA.has(first);
		default:
			return true;
	}
}

/** Why an upload may not write this path (relative to the sourcemod folder); null when it may. */
export function lockedReason(path: string): string | null {
	const [root = "", ...rest] = path.toLowerCase().split("/");
	return isLocked(root, rest) ? TITAN : null;
}
