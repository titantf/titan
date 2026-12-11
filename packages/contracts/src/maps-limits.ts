// Map database rules without zod, for client bundles (`@hype/contracts/maps`
// re-exports them next to its schemas): BSP names, game modes, list sorts,
// modeOfMap.

/**
 * A BSP name as the game writes it (the key of /api/maps/:name and of the
 * web's /maps/:name): a letter, digit or "_" first, then those, "." and "-",
 * at most 128 characters.
 */
export const MAP_NAME_RE = /^\w[\w.-]{0,127}$/u;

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
	"boss",
	"chill",
	"other",
] as const;
export type MapMode = (typeof MAP_MODES)[number];

/** True for a known mode (a URL value or a staff override). */
export const isMapMode = (value: string): value is MapMode =>
	(MAP_MODES as readonly string[]).includes(value);

/**
 * The mode of a map from its BSP name: the prefix before the first "_".
 * Unknown prefixes are "other" (staff can override it per map).
 */
export function modeOfMap(name: string): MapMode {
	const prefix = name.toLowerCase().split("_")[0] ?? "";
	const aliases: Record<string, MapMode> = {
		achievement: "chill",
		ach: "chill",
		dr: "other",
		jump: "jump",
		rj: "jump",
		saxton: "vsh",
		tfdb: "dodgeball",
	};
	if (isMapMode(prefix)) {
		return prefix;
	}
	return aliases[prefix] ?? "other";
}

/** GET /api/maps?sort=&mode=&q=&cursor= */
export const MAP_SORTS = [
	"played",
	"rating",
	"newest",
	"players",
	"name",
] as const;
export type MapSort = (typeof MAP_SORTS)[number];

/** The list's order when the URL names none. */
export const MAP_DEFAULT_SORT: MapSort = "played";
/** Maps per page of GET /api/maps (one "Load more" of the wall). */
export const MAP_LIST_PAGE_SIZE = 48;
/** Largest `limit` GET /api/maps accepts. */
export const MAP_LIST_MAX_LIMIT = 100;
/** Longest search GET /api/maps accepts (the web trims the URL to it). */
export const MAP_SEARCH_MAX = 64;
