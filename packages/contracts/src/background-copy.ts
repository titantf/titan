/**
 * The small copy of a profile background that lives on another site (#1459).
 * Those pictures are as large as their owner found them, and a phone waited
 * for all of it. The API makes one copy a phone can show at once; the site
 * asks for it by the address below. Backgrounds on titan.tf's own hosts have
 * their copies from /img (packages/site/src/lib/art-src.ts).
 */

const STEAM_ID = /^\d{17}$/;
const OWN_HOST = /(?:^|\.)titan\.tf$/i;
/** May move, and a copy stands still. */
const MOVES = /\.gif$/i;
/** A prime below 2^32: the mark stays a whole number JavaScript counts exactly. */
const MARK_MOD = 4_294_967_291;

/** The file name of a copy: the mark of the address it was made from. */
export const BACKGROUND_COPY_FILE = /^[0-9a-z]{1,7}\.webp$/;

/**
 * The file name of the copy of `address`. A new background has a new name, so
 * a copy can be kept for a year. It is no secret and no proof: the API looks up
 * the address itself and only compares.
 */
export function backgroundCopyFile(address: string): string {
	let mark = 7;
	for (const char of address) {
		mark = (mark * 31 + (char.codePointAt(0) ?? 0)) % MARK_MOD;
	}
	return `${mark.toString(36)}.webp`;
}

/** Whether the API makes a copy of this background: https, on another site, and still. */
export function hasBackgroundCopy(address: string): boolean {
	if (!(address.startsWith("https://") && URL.canParse(address))) {
		return false;
	}
	const { hostname, pathname } = new URL(address);
	return !(OWN_HOST.test(hostname) || MOVES.test(pathname));
}

/** Where the copy of a player's saved background is, or null when there is none. */
export function backgroundCopyPath(
	steamId: string,
	address: string
): string | null {
	return STEAM_ID.test(steamId) && hasBackgroundCopy(address)
		? `/api/social/profiles/${steamId}/background/${backgroundCopyFile(address)}`
		: null;
}
