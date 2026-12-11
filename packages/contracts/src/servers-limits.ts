// Game server rules without zod, for client bundles (`@hype/contracts/servers`
// re-exports them next to its schemas): ping points and the seeding target.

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
 * Human players a server needs before it stops seeding (+50% XP while it has
 * fewer): 3 on Mann vs. Machine maps, 5 on everything else. The server marks
 * `state.seeding` with it; the server list says how many more it takes.
 */
export const seedingTarget = (map: string): number =>
	map.startsWith("mvm_") ? 3 : 5;
