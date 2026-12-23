// Which of a map's pictures is its cover (titantf/titan#969): one order by
// kind, for the maps page, the server list, the Play page and share images.
import type { MapShot } from "./maps";

/**
 * Best first. A picture from inside the map always beats a menu picture:
 * those are logo cards and photo collages.
 */
const COVER_ORDER: readonly MapShot["kind"][] = [
	"upload",
	"spectator",
	"scraped",
	"overview",
	"menu",
];

/** The file name the menu pictures are stored under (scripts/valve-assets/map-menu-pictures.py). */
const MENU_FILE = "/menu.webp";

/** Place of a kind in the cover order; 0 is best, unknown kinds come last. */
export function coverRank(kind: string): number {
	const at = (COVER_ORDER as readonly string[]).indexOf(kind);
	return at < 0 ? COVER_ORDER.length : at;
}

/** Whether a picture link is the map's own menu picture. */
export const isMenuPicture = (url: string) => url.endsWith(MENU_FILE);

/** Kinds staff can choose; the others are only ever stand-ins. */
export const canBeChosen = (kind: string) =>
	coverRank(kind) < coverRank("overview");

/**
 * Pictures in cover order: the chosen one, then by kind. Pictures of one
 * kind keep the order they came in (newest first).
 */
export function inCoverOrder<T extends { id: string; kind: string }>(
	shots: readonly T[],
	chosenId: string | null | undefined
): T[] {
	const place = (shot: T) =>
		shot.id === chosenId && canBeChosen(shot.kind) ? -1 : coverRank(shot.kind);
	return [...shots].sort((a, b) => place(a) - place(b));
}

/** The cover among a map's approved pictures, or null when it has none. */
export const pickCover = <T extends { id: string; kind: string }>(
	shots: readonly T[],
	chosenId: string | null | undefined
): T | null => inCoverOrder(shots, chosenId)[0] ?? null;
