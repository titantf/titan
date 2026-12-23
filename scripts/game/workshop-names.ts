/**
 * Names of the Workshop maps in the Hub's UMC map cycle (titantf/titan#763),
 * written by `bun run game:missions` (./gen-missions.ts) for the site.
 *
 * The cycle and the map pools name a Workshop map `workshop_<id>`; its map
 * file's name is only in the cycle's "display" ("gg_hydro_v18 (Gun Game)").
 * Commented-out entries count too: an older pool can still have the map.
 */
export const WORKSHOP_CYCLE_PATH = "game/custom/hub/umc_mapcycle.txt";
export const WORKSHOP_NAMES_PATH =
	"apps/server/src/services/servers/map-pools/workshop-names.json";

const ENTRY =
	/^(?<lead>[ \t/]*)"workshop_(?<id>\d{1,20})"\s*\{(?<body>[^{}\n]*)\}/gmu;
const DISPLAY = /"display"\s*"(?<display>[^"]*)"/u;
/** A map file's name, as titan-mapfetch checks it. */
const MAP_NAME = /^[a-z0-9_][a-z0-9_.-]{0,62}$/u;

/** Map name by Workshop id; an entry in use wins over a commented-out one. */
export function readWorkshopNames(cycle: string): Map<string, string> {
	const live = new Map<string, string>();
	const off = new Map<string, string>();
	for (const { groups } of cycle.matchAll(ENTRY)) {
		const { body = "", id = "", lead = "" } = groups ?? {};
		const display = DISPLAY.exec(body)?.groups?.display ?? "";
		const name = (display.split("(")[0] ?? "").trim().toLowerCase();
		if (MAP_NAME.test(name)) {
			(lead.includes("/") ? off : live).set(id, name);
		}
	}
	return new Map([...off, ...live]);
}

/** One line per map, by id, so a new map is a one-line diff. */
export function renderWorkshopNames(names: Map<string, string>): string {
	const rows = [...names].toSorted(([a], [b]) => Number(a) - Number(b));
	return `${JSON.stringify(Object.fromEntries(rows), null, 2)}\n`;
}
