/**
 * Pictures of TF2 maps that ship with the site: by the map's base name, the
 * game's own main menu backgrounds of those maps (public/servers/menu, see
 * CREDITS.txt there) and the Harvest render of the arcade farm; by the full
 * name, the game's map select picture of every stock map
 * (stock-map-pictures.ts). Custom maps get theirs from the map library
 * (staff thumbnails, filled from each BSP's own menu picture). A server row
 * shows its map's picture; a map without one gets its mode's cover
 * (modes.ts `coverOf`). Pure (bun-tested in map-pictures.test.ts, which also
 * checks every file is there).
 */
import { MENU_BACKDROPS, type MenuBackdrop } from "./lobby/menu-backdrops";
import { STOCK_MAP_PICTURES } from "./stock-map-pictures";

export const MAP_PICTURES: Readonly<Record<string, string>> = {
	"2fort": "/servers/menu/2fort-1280.webp",
	gravelpit: "/servers/menu/gravelpit-1280.webp",
	harvest: "/arcade/farm/tf2/harvest-day-1280.webp",
	upward: "/servers/menu/upward-1280.webp",
};

const WORD = /[a-z0-9]+/g;
const WORKSHOP_ID = /\.ugc\d+$/;

/**
 * A map file name's base name: no workshop folder, no mode prefix and no
 * version or event suffix ("ctf_2fort" and "ctf_2fort_invasion" are
 * "2fort", "koth_harvest_final" is "harvest", "workshop/pl_upward" is
 * "upward"). Lower case; "" for an empty name.
 */
export function mapBaseName(map: string): string {
	const file = map.toLowerCase().split("/").pop() ?? "";
	const words = file.match(WORD) ?? [];
	// One word ("2fort") has no prefix; else the first word is the mode's.
	return (words.length > 1 ? words[1] : words[0]) ?? "";
}

/**
 * A map file name without its workshop folder and workshop id, lower case
 * ("workshop/pl_badwater.ugc123" is "pl_badwater").
 */
export function mapFileName(map: string): string {
	const file = map.toLowerCase().split("/").pop() ?? "";
	return file.replace(WORKSHOP_ID, "");
}

/** The picture of a map, or null when the site has none for it. */
export function mapPicture(map: string | null | undefined): string | null {
	if (!map) {
		return null;
	}
	const base = mapBaseName(map);
	if (Object.hasOwn(MAP_PICTURES, base)) {
		return MAP_PICTURES[base] ?? null;
	}
	const file = mapFileName(map);
	return STOCK_MAP_PICTURES.has(file) ? `/servers/stock/${file}.webp` : null;
}

/**
 * What the PLAY card's backdrop shows for the map on it: the game's main
 * menu picture of that map (served at every width), a staff thumbnail or
 * another picture of it, or null when the site has none (the visit's
 * random main menu picture stands in).
 */
export type MapBackdrop =
	| { kind: "menu"; backdrop: MenuBackdrop }
	| { kind: "picture"; src: string };

export function mapBackdrop(
	map: string | null | undefined,
	thumbnails: ReadonlyMap<string, string>
): MapBackdrop | null {
	if (!map) {
		return null;
	}
	const staff = thumbnails.get(map);
	if (staff) {
		return { kind: "picture", src: staff };
	}
	const base = mapBaseName(map);
	const menu = MENU_BACKDROPS.find((b) => b.key === base);
	if (menu) {
		return { backdrop: menu, kind: "menu" };
	}
	const src = mapPicture(map);
	return src ? { kind: "picture", src } : null;
}
