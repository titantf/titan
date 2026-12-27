/**
 * Region ping points (titantf/titan#942): a tiny https file in the same cloud
 * region as a group of game servers, for servers that have no ping point of
 * their own. A browser cannot send the game's UDP queries, and the game
 * machines answer nothing else, so the page times this file instead: the same
 * route as far as the region's data centre. The reading is shown with "~"
 * and says so in its tooltip.
 *
 * The files are Azure Storage static websites, one per region the servers run
 * in (group ryu-gameserver-sea, tag purpose=titan-ping-942). A new region gets
 * a new line here and in `PING_CONNECT_SOURCES` (lib/csp.ts; grade.test.ts
 * checks both agree).
 */

export interface RegionPingPoint {
	/** Where the servers of that region run, for the tooltip. */
	place: string;
	target: string;
}

/**
 * The file each ping point serves. Its name must never look like tracking:
 * ad blockers' default lists drop such requests, and the player then sees no
 * ping. EasyPrivacy's `/ping.gif?` rule blocked the first name for every
 * uBlock Origin, Brave and Firefox strict user (#942); grade.test.ts keeps
 * the words those lists look for out of the address.
 */
export const PING_FILE = "/healthz.txt";

/** By the `region` a server carries (HK, SEA, EU, US, ...). */
export const REGION_PING_POINTS: Readonly<Record<string, RegionPingPoint>> = {
	EU: {
		place: "Frankfurt, Germany",
		target: `https://titanpingeu.z1.web.core.windows.net${PING_FILE}`,
	},
	HK: {
		place: "Hong Kong",
		target: `https://titanpinghk.z7.web.core.windows.net${PING_FILE}`,
	},
	SEA: {
		place: "Kuala Lumpur, Malaysia",
		target: `https://titanpingmy.z48.web.core.windows.net${PING_FILE}`,
	},
	US: {
		place: "Virginia, US East",
		target: `https://titanpingus.z13.web.core.windows.net${PING_FILE}`,
	},
};

export const regionPingPoint = (
	region: string | null | undefined
): RegionPingPoint | null =>
	(region && REGION_PING_POINTS[region.toUpperCase()]) || null;

/** The origins pages must be allowed to call (connect-src). */
export const regionPingOrigins = (): string[] =>
	Object.values(REGION_PING_POINTS).map((p) => new URL(p.target).origin);
