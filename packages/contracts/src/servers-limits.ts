// Game server rules without zod, for client bundles (`@hype/contracts/servers`
// re-exports them next to its schemas): ping points, the seeding target and the
// player count that alerts staff.

/**
 * Ping points are titan.tf subdomains. The site's security policy lets pages
 * call only those (`PING_CONNECT_SOURCES` in apps/web/src/lib/csp.ts).
 */
export const PING_HOST_SUFFIX = ".titan.tf";

/** Longest ping point address an admin can save. */
export const PING_URL_MAX_LENGTH = 200;

/** Why an address was refused (admin form and API, one wording). */
export const PING_URL_HINT = `Use an https address on a ${PING_HOST_SUFFIX.slice(1)} subdomain, like https://ping-sg1.titan.tf/`;

/**
 * The address a browser may time to show a player's own ping to a game
 * server: https only (a page on https cannot call http), a titan.tf
 * subdomain, no sign-in part, no fragment. Anything else gives null and the
 * server shows no ping.
 */
export function pingTarget(raw: string | null | undefined): string | null {
	const value = (raw ?? "").trim();
	if (!value || value.length > PING_URL_MAX_LENGTH) {
		return null;
	}
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return null;
	}
	if (
		url.protocol !== "https:" ||
		url.username ||
		url.password ||
		!url.hostname.endsWith(PING_HOST_SUFFIX)
	) {
		return null;
	}
	url.hash = "";
	return url.toString();
}

/**
 * Does the server play Mann vs. Machine: on an `mvm_` map (any case), or by its
 * tag, with Attack on Teufort on normal maps?
 */
export const playsMvm = (map: string, tags: readonly string[]): boolean =>
	map.toLowerCase().startsWith("mvm_") || tags.includes("mvm");

/**
 * Human players a server needs before it stops seeding (+50% XP while it has
 * fewer): 3 on Mann vs. Machine, 5 on everything else. A server tagged `mvm`
 * plays Mann vs. Machine on normal maps too (Attack on Teufort). The server marks
 * `state.seeding` with it; the server list says how many more it takes.
 */
export const seedingTarget = (map: string, tags: readonly string[]): number =>
	playsMvm(map, tags) ? 3 : 5;

/** Highest player count an alert can be set to: a full TF2 server. */
export const PLAYER_ALERT_MAX = 100;

/** Why a number was refused (admin forms and API, one wording). */
export const PLAYER_ALERT_HINT = `Use a whole number from 0 to ${PLAYER_ALERT_MAX}`;

const DIGITS = /^\d{1,3}$/;

/** The typed player count of an alert (#409); null when empty or refused. */
export function playerAlertNumber(raw: string): number | null {
	const value = raw.trim();
	return DIGITS.test(value) && Number(value) <= PLAYER_ALERT_MAX
		? Number(value)
		: null;
}
