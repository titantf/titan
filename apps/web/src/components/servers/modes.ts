/**
 * The game modes Titan runs, how a server is told to be one, and the cover
 * a server card shows. One table: a mode's name, its server tags, its map
 * prefixes and its cover, a TF2 main menu or title screen (public/servers/covers/<key>.webp). The
 * colour of a mode lives in servers.css (`[data-mode]`). Pure
 * (bun-tested in modes.test.ts).
 */
import { mapPicture } from "./map-pictures";
import type { ServerView } from "./types";

export type ModeKey =
	| "machineattacks"
	| "mvm"
	| "dodgeball"
	| "jailbreak"
	| "deathrun"
	| "freak"
	| "slender"
	| "zombie"
	| "payload"
	| "koth"
	| "chill"
	| "classic";

export interface Mode {
	key: ModeKey;
	label: string;
	/** Map name prefixes of the mode, lower case. */
	prefixes: readonly string[];
	/** Server tags that name the mode, lower case, matched whole. */
	tags: readonly string[];
}

/**
 * In the order a server is matched: Machine Attacks before MvM (its servers
 * carry both tags), the community modes before the stock map prefixes, and
 * Classic (control points, capture the flag, arena) for everything else.
 */
export const MODES: readonly Mode[] = [
	{
		key: "machineattacks",
		label: "Machine Attacks",
		prefixes: [],
		tags: ["machineattacks"],
	},
	{ key: "mvm", label: "Mann vs. Machine", prefixes: ["mvm_"], tags: ["mvm"] },
	{
		key: "dodgeball",
		label: "Dodgeball",
		prefixes: ["tfdb_", "db_"],
		tags: ["dodgeball", "tfdb"],
	},
	{
		key: "jailbreak",
		label: "Jailbreak",
		prefixes: ["jb_", "ba_jail", "jail_"],
		tags: ["jailbreak", "jb"],
	},
	{
		key: "deathrun",
		label: "Deathrun",
		prefixes: ["dr_", "deathrun_"],
		tags: ["deathrun"],
	},
	{
		key: "freak",
		label: "Freak Fortress",
		prefixes: ["vsh_", "ff2_"],
		tags: ["vsh", "ff2", "freakfortress", "saxtonhale"],
	},
	{
		key: "slender",
		label: "Slender Fortress",
		prefixes: ["slender_", "sf2_"],
		tags: ["slender", "slenderfortress", "sf2"],
	},
	{
		key: "zombie",
		label: "Zombies",
		prefixes: ["zf_", "szf_", "zs_", "zm_"],
		tags: ["zombie", "zombies", "zombiefortress", "zombiesurvival"],
	},
	{ key: "payload", label: "Payload", prefixes: ["pl_", "plr_"], tags: [] },
	{ key: "koth", label: "King of the Hill", prefixes: ["koth_"], tags: [] },
	{
		key: "chill",
		label: "Chill zone",
		prefixes: ["trade_", "idle_", "afk_", "achievement_idle"],
		tags: ["afk", "chill", "trade", "idle"],
	},
	{ key: "classic", label: "Classic", prefixes: [], tags: [] },
];

const BY_KEY = new Map(MODES.map((m) => [m.key, m]));
const CLASSIC = BY_KEY.get("classic") as Mode;

export const modeByKey = (key: ModeKey): Mode => BY_KEY.get(key) ?? CLASSIC;

/**
 * A server's mode: its tags first (staff set them), then the mission it runs
 * (Machine Attacks missions end in "machineattacks"), then its map's prefix.
 * An offline server has no map: its tags decide, else Classic.
 */
export function modeOf(server: Pick<ServerView, "tags" | "state">): Mode {
	const tags = new Set(server.tags.map((t) => t.toLowerCase()));
	const byTag = MODES.find((m) => m.tags.some((t) => tags.has(t)));
	if (byTag) {
		return byTag;
	}
	const mission = (server.state?.mission ?? "").toLowerCase();
	if (mission.includes("machineattacks")) {
		return modeByKey("machineattacks");
	}
	const map = (server.state?.map ?? "").toLowerCase();
	return (
		MODES.find((m) => m.prefixes.some((p) => map.startsWith(p))) ?? CLASSIC
	);
}

/** The cover of a mode: TF2 main menu art from the game files. */
export const modeCover = (key: ModeKey): string =>
	`/servers/covers/${key}.webp`;

/**
 * Staff map thumbnails by map name (`GET /api/servers/maps?scope=all`),
 * empty thumbnails left out.
 */
export function thumbnailsByMap(
	items: readonly { map: string; thumbnailUrl: string }[]
): ReadonlyMap<string, string> {
	return new Map(
		items.filter((i) => i.thumbnailUrl).map((i) => [i.map, i.thumbnailUrl])
	);
}

const NO_THUMBNAILS: ReadonlyMap<string, string> = new Map();

/**
 * A server's cover: the staff thumbnail of its map when set, else the site's
 * own picture of that map (map-pictures.ts), else its mode's.
 */
export function coverOf(
	server: Pick<ServerView, "tags" | "state">,
	thumbnails: ReadonlyMap<string, string> = NO_THUMBNAILS
): string {
	const map = server.state?.map;
	return (
		(map && thumbnails.get(map)) ||
		mapPicture(map) ||
		modeCover(modeOf(server).key)
	);
}
