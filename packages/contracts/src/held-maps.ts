/**
 * Maps on hold: maps no server may load for now (titantf/titan#1453).
 *
 * The site's consoles refuse a command that loads one, and a map pool cannot
 * have one. The game servers have the same list in
 * game/server/plugins/titan-mapfetch/held.sp, which also stops the commands
 * staff type in the game and names that are only a part of the map's name.
 *
 * To hold a map, add it to both files. To lift a hold, delete it from both.
 * scripts/game/held-maps.test.ts checks that the two lists are the same.
 */
export interface HeldMap {
	map: string;
	/** Reads after "This map is on hold because". */
	reason: string;
}

export const HELD_MAPS: HeldMap[] = [
	{ map: "mvm_ma_ep7_3_v3", reason: "it crashes players' games" },
	// titantf/titan#3419, a Workshop map: its name in a vote list, then the map's own name.
	{
		map: "workshop_2940990507",
		reason: "it stops some players' games as they enter",
	},
	{
		map: "mre_highschool_a8d2",
		reason: "it stops some players' games as they enter",
	},
];

const MAP_PATH_RE = /^maps\/|\.bsp$/g;
/** "map (group)", as a vote list shows a map. */
const MAP_GROUP_RE = / \(.*$/;
/** What the game calls a Workshop map: "workshop/<id>" or "workshop/<map>.ugc<id>". */
const WORKSHOP_PATH_RE = /^workshop\/(?:(.+)\.ugc)?(\d+)$/;

/**
 * The hold on a map, whatever the case, with or without `maps/` and `.bsp`. A
 * Workshop map is on hold by its id and by the map's own name.
 */
export function heldMap(name: string): HeldMap | null {
	const map = name
		.trim()
		.toLowerCase()
		.replace(MAP_GROUP_RE, "")
		.replace(MAP_PATH_RE, "");
	const workshop = WORKSHOP_PATH_RE.exec(map);
	const names = workshop ? [`workshop_${workshop[2]}`, workshop[1]] : [map];
	return HELD_MAPS.find((held) => names.includes(held.map)) ?? null;
}

/** "This map is on hold because it crashes the server". */
export const heldMapMessage = (held: HeldMap): string =>
	`This map is on hold because ${held.reason}`;

/** Commands that run another command, or set a value, named after them. */
const WRAPPERS = new Set(["rcon", "sm_cvar", "sm_rcon"]);
const MAP_COMMANDS = new Set([
	"changelevel",
	"changelevel2",
	"map",
	"nextlevel",
	"sm_map",
	"sm_nextmap",
	"sm_setnextmap",
	"sm_votemap",
]);
const WORDS_RE = /[\s"]+/;

/** The map on hold a console line would load; null when there is none. */
export function heldMapInCommand(line: string): HeldMap | null {
	for (const command of line.split(";")) {
		const words = command.toLowerCase().split(WORDS_RE).filter(Boolean);
		while (words[0] && WRAPPERS.has(words[0])) {
			words.shift();
		}
		const [name = "", ...args] = words;
		if (MAP_COMMANDS.has(name)) {
			for (const arg of args) {
				const held = heldMap(arg);
				if (held) {
					return held;
				}
			}
		}
	}
	return null;
}
