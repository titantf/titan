/**
 * The game modes Titan runs, how a server is told to be one, and the cover
 * a server card shows. One table: a mode's name, its server tags, its map
 * prefixes and its cover, a TF2 main menu or title screen (public/servers/covers/<key>.webp). The
 * colour of a mode lives in servers.css (`[data-mode]`). Pure
 * (bun-tested in modes.test.ts).
 */
import { mapCover } from "./map-pictures";

/** What tells a server's mode and cover; the website's and the launcher's fit. */
interface ModeServer {
	state: { map: string; mapCover?: string; mission?: string } | null;
	tags: readonly string[];
}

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
	| "idle"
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
		prefixes: ["dr_", "deathrun_", "vsh_dr_"],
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
		key: "idle",
		label: "Idle",
		prefixes: ["idle_", "achievement_idle"],
		tags: ["idle"],
	},
	{
		key: "chill",
		label: "Chill zone",
		prefixes: ["trade_", "afk_"],
		tags: ["afk", "chill", "trade"],
	},
	{ key: "classic", label: "Classic", prefixes: [], tags: [] },
];

const BY_KEY = new Map(MODES.map((m) => [m.key, m]));
const CLASSIC = BY_KEY.get("classic") as Mode;

export const modeByKey = (key: ModeKey): Mode => BY_KEY.get(key) ?? CLASSIC;

/** The mode a map's name tells by its prefix, or null. */
function modeOfMap(map: string | null | undefined): Mode | null {
	const name = (map ?? "").toLowerCase();
	return MODES.find((m) => m.prefixes.some((p) => name.startsWith(p))) ?? null;
}

/**
 * A server's mode: its tags first (staff set them), then the mission it runs
 * (Machine Attacks missions end in "machineattacks"), then its map's prefix.
 * An offline server has no map: its tags decide, else Classic.
 */
export function modeOf(server: ModeServer): Mode {
	const tags = new Set(server.tags.map((t) => t.toLowerCase()));
	const byTag = MODES.find((m) => m.tags.some((t) => tags.has(t)));
	if (byTag) {
		return byTag;
	}
	const mission = (server.state?.mission ?? "").toLowerCase();
	if (mission.includes("machineattacks")) {
		return modeByKey("machineattacks");
	}
	return modeOfMap(server.state?.map) ?? CLASSIC;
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
 * The picture of a map: its cover from the maps database, else the cover of
 * the mode its name tells, else of `mode`. Never a menu collage (#1617).
 */
export const mapPictureUrl = (
	covers: ReadonlyMap<string, string>,
	map: string | null | undefined,
	mode: ModeKey = "classic"
): string => mapCover(covers, map) || modeCover(modeOfMap(map)?.key ?? mode);

/**
 * A server's cover: its map's picture from the maps database (sent with the
 * server, or looked up in `covers`), else its mode's.
 */
export function coverOf(
	server: ModeServer,
	covers: ReadonlyMap<string, string> = NO_THUMBNAILS
): string {
	return (
		server.state?.mapCover ||
		mapCover(covers, server.state?.map) ||
		modeCover(modeOf(server).key)
	);
}
