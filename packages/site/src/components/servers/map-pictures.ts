/**
 * A map's picture is its cover in the maps database (`mapCover`); a map
 * without one gets its mode's cover (modes.ts `mapPictureUrl`). There is no
 * other source: TF2's small menu pictures are gone from the site (#1617).
 * Draw one with `MapPicture` (map-picture.tsx). Pure (bun-tested in
 * map-pictures.test.ts).
 */
import { MENU_BACKDROPS, type MenuBackdrop } from "./lobby/menu-backdrops";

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

/**
 * A map's picture from the maps database (use-map-thumbnails.ts, keyed by
 * lower-case name), by the name a server or rotation gives it. Null when it
 * has none.
 */
export function mapCover(
	covers: ReadonlyMap<string, string>,
	map: string | null | undefined
): string | null {
	if (!map) {
		return null;
	}
	return covers.get(map) ?? covers.get(mapFileName(map)) ?? null;
}

/**
 * What the PLAY card's backdrop shows for the map on it: its picture from
 * the maps database, else the game's main menu picture of that map (served
 * at every width), or null when the site has neither (the visit's random main
 * menu picture stands in). `sent` is the picture the server list came with
 * (`state.mapCover`): it is there from the first HTML, `covers` only after a
 * read of its own.
 */
export type MapBackdrop =
	{ kind: "menu"; backdrop: MenuBackdrop } | { kind: "picture"; src: string };

export function mapBackdrop(
	map: string | null | undefined,
	covers: ReadonlyMap<string, string>,
	sent?: string
): MapBackdrop | null {
	if (!map) {
		return null;
	}
	const cover = sent || mapCover(covers, map);
	if (cover) {
		return { kind: "picture", src: cover };
	}
	const base = mapBaseName(map);
	const menu = MENU_BACKDROPS.find((b) => b.key === base);
	return menu ? { backdrop: menu, kind: "menu" } : null;
}
