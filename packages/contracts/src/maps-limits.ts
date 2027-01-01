// Map database rules without zod, for client bundles (`@hype/contracts/maps`
// re-exports them next to its schemas): BSP names, game modes, list sorts,
// modeOfMap.

/**
 * A BSP name as the game writes it (the key of /api/maps/:name and of the
 * web's /maps/:name): a letter, digit or "_" first, then those, ".", "!" and "-",
 * at most 128 characters.
 */
export const MAP_NAME_RE = /^\w[\w.!-]{0,127}$/;

/** Game modes by BSP prefix, plus Titan's own community modes. */
export const MAP_MODES = [
	"cp",
	"koth",
	"pl",
	"plr",
	"ctf",
	"pd",
	"sd",
	"arena",
	"mvm",
	"pass",
	"tc",
	"vsh",
	"zi",
	"trade",
	"jump",
	"surf",
	"dodgeball",
	"slender",
	"deathrun",
	"bhop",
	"jailbreak",
	"prophunt",
	"zombies",
	"boss",
	"chill",
	"other",
] as const;
export type MapMode = (typeof MAP_MODES)[number];

/** What each mode is called. */
export const MAP_MODE_LABEL: Readonly<Record<MapMode, string>> = {
	arena: "Arena",
	bhop: "Bunny Hop",
	boss: "Boss",
	chill: "Chill",
	cp: "Control Points",
	ctf: "Capture the Flag",
	deathrun: "Deathrun",
	dodgeball: "Dodgeball",
	jailbreak: "Jailbreak",
	jump: "Jump",
	koth: "King of the Hill",
	mvm: "Mann vs. Machine",
	other: "Other",
	pass: "PASS Time",
	pd: "Player Destruction",
	pl: "Payload",
	plr: "Payload Race",
	prophunt: "Prop Hunt",
	sd: "Special Delivery",
	slender: "Slender Fortress",
	surf: "Surf",
	tc: "Territorial Control",
	trade: "Trade",
	vsh: "Versus Saxton Hale",
	zi: "Zombie Infection",
	zombies: "Zombies",
};

/** True for a known mode (a URL value or a staff override). */
export const isMapMode = (value: string): value is MapMode =>
	(MAP_MODES as readonly string[]).includes(value);

/** Prefixes that are not called like their mode. */
const MODE_OF_PREFIX: ReadonlyMap<string, MapMode> = new Map([
	["ach", "chill"],
	["achievement", "chill"],
	["ba", "jailbreak"],
	["db", "dodgeball"],
	["dr", "deathrun"],
	["ff2", "vsh"],
	["jail", "jailbreak"],
	["jb", "jailbreak"],
	["ph", "prophunt"],
	["rj", "jump"],
	["saxton", "vsh"],
	["sf2", "slender"],
	["szf", "zombies"],
	["tfdb", "dodgeball"],
	["ze", "zombies"],
	["zf", "zombies"],
	["zm", "zombies"],
	["zom", "zombies"],
	["zs", "zombies"],
]);

/** Deathrun maps for the Saxton Hale plugin: the players run, no boss. */
const VSH_DEATHRUN = "vsh_dr_";

/**
 * The mode of a map from its BSP name: the prefix before the first "_".
 * Unknown prefixes are "other" (staff can override it per map).
 */
export function modeOfMap(name: string): MapMode {
	const small = name.toLowerCase();
	if (small.startsWith(VSH_DEATHRUN)) {
		return "deathrun";
	}
	const prefix = small.split("_")[0] ?? "";
	return isMapMode(prefix) ? prefix : (MODE_OF_PREFIX.get(prefix) ?? "other");
}

/** GET /api/maps?sort=&mode=&q=&cursor= */
export const MAP_SORTS = [
	"played",
	"players",
	"week",
	"rating",
	"alltime",
	"newest",
	"updated",
	"name",
] as const;
export type MapSort = (typeof MAP_SORTS)[number];

/**
 * The rows above the full list (GET /api/maps/rows), top to bottom. Each is
 * the start of the list in the sort of the same name.
 */
export const MAP_ROWS = [
	"players",
	"week",
	"rating",
	"alltime",
	"newest",
	"updated",
] as const satisfies readonly MapSort[];
export type MapRow = (typeof MAP_ROWS)[number];
/** Maps in a row. */
export const MAP_ROW_SIZE = 6;
/** A row with fewer maps than this is left out. */
export const MAP_ROW_MIN = 3;
/** Days a new version counts as "Just updated" in the row of that name. */
export const MAP_UPDATED_DAYS = 90;
/** Ratings a map needs to rank among the top rated. */
export const MAP_RATED_MIN = 20;

/** The list's order when the URL names none. */
export const MAP_DEFAULT_SORT: MapSort = "played";
/** Maps per page of GET /api/maps (one "Load more" of the wall). */
export const MAP_LIST_PAGE_SIZE = 48;
/** Largest `limit` GET /api/maps accepts. */
export const MAP_LIST_MAX_LIMIT = 100;
/** Longest search GET /api/maps accepts (the web trims the URL to it). */
export const MAP_SEARCH_MAX = 64;
