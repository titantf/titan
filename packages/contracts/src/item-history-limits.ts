// Item history rules without zod, for client bundles
// (`@hype/contracts/item-history` re-exports them next to its schemas):
// serials, page sizes and the kinds of drop.
import type { ItemQuality } from "./items";

/* --------------------------------- serial --------------------------------- */

// A serial is a running number: one numbering for every copy of every item
// on the site, handed out when the copy is first seen by the history and
// never reused. A burned number (its transaction rolled back) is a gap.

const SERIAL_INPUT_RE = /^#?\d{1,3}(?:[,\s]?\d{3})*$|^#?\d{1,15}$/;
const SERIAL_NOISE_RE = /[#,\s]/g;
const THOUSANDS_RE = /\B(?=(\d{3})+(?!\d))/g;

/** Highest serial a client may ask for (keeps route params safe integers). */
export const SERIAL_MAX = 999_999_999_999;

/**
 * Serial from what a person typed or a URL carried (`#12,045`, `12045`), or
 * null when it cannot be one.
 */
export function parseSerial(input: string): number | null {
	const text = input.trim();
	if (!SERIAL_INPUT_RE.test(text)) {
		return null;
	}
	const serial = Number(text.replace(SERIAL_NOISE_RE, ""));
	return Number.isSafeInteger(serial) && serial >= 1 && serial <= SERIAL_MAX
		? serial
		: null;
}

/** How a serial is written for people: `#12,045`. */
export const formatSerial = (serial: number): string =>
	`#${String(serial).replace(THOUSANDS_RE, ",")}`;

/** Events per history page. */
export const HISTORY_PAGE_SIZE = 20;
export const HISTORY_PAGE_MAX = 50;
/** Rows of the "Recent movements" section. */
export const RECENT_MOVES_LIMIT = 8;
/** Owners in the "Owners" list of one copy's page, newest first. */
export const OWNERS_LIMIT = 50;

/* ---------------------------------- drops --------------------------------- */

/** How a player newly received an item by luck or play. */
export const DROP_HOWS = ["drop", "unbox", "craft", "reward"] as const;
export type DropHow = (typeof DROP_HOWS)[number];

/** The feed keeps rows this long (TTL index on `createdAt`). */
export const DROP_FEED_DAYS = 90;

/**
 * The one threshold of "notable": this quality and above, plus anything that
 * came out of a chest. The public feed shows notable rows unless the reader
 * picks a minimum quality.
 */
export const NOTABLE_MIN_QUALITY: ItemQuality = "Rare";

/** Rows per feed page, and of the "best of the last 24 hours" cards. */
export const DROPS_PAGE_SIZE = 30;
export const DROPS_BEST_LIMIT = 4;
export const DROPS_SERVERS_LIMIT = 5;
/** The web feed asks for new rows this often while the tab is visible. */
export const DROPS_POLL_MS = 15_000;
