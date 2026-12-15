// Features the API holds off. Three wait on an env switch (apps/server
// lib/feature-gate.ts: GUILDS_API_ENABLED, FACTIONS_API_ENABLED,
// ITEMS_HISTORY_ENABLED for item history; the drops feed answers either
// way); `servers`
// follows the data: it is on once at least one game server is registered
// (apps/server services/servers/servers-live.ts). While one is off no client
// may link there: /guilds redirects, /item 404s and /servers opens only on its
// "no game server is up" lobby. `GET /api/core/flags/switches` reports
// them as on/off booleans and nothing else; zod-free, for client bundles
// (the schema is in ./flags).

/** The public read that reports the switches (no sign-in, cached 30 s). */
export const FEATURE_SWITCHES_PATH = "/api/core/flags/switches";

/** Every switch the API reports, in a fixed order. */
export const FEATURE_SWITCH_KEYS = [
	"factions",
	"guilds",
	"items",
	"servers",
] as const;

export type FeatureSwitchKey = (typeof FEATURE_SWITCH_KEYS)[number];

/** `GET /api/core/flags/switches` → `{ factions, guilds, items, servers }`, each on or off. */
export type FeatureSwitches = Record<FeatureSwitchKey, boolean>;

/** The site sections each switch holds off: each page and everything below it. */
export const FEATURE_SWITCH_PATHS: Readonly<
	Record<FeatureSwitchKey, readonly string[]>
> = {
	factions: ["/factions"],
	guilds: ["/guilds"],
	// The history page of one copy (`/item/<serial>`). The drops feed
	// (`/drops`) is not switched: its API answers whatever this says.
	items: ["/item"],
	// The server list, one server's page, random join and disconnects.
	servers: ["/servers"],
};

const QUERY_OR_HASH = /[?#]/u;

/**
 * Only a value that is exactly `true` turns a switch on, like the server's
 * env read: a missing answer, a failed read or a malformed field keeps the
 * feature hidden.
 */
function parseSwitches(data: unknown): FeatureSwitches {
	const record =
		typeof data === "object" && data !== null
			? (data as Record<string, unknown>)
			: {};
	return Object.fromEntries(
		FEATURE_SWITCH_KEYS.map((key) => [key, record[key] === true])
	) as FeatureSwitches;
}

/** Every switch off: what a client shows before the first answer. */
export const SWITCHES_OFF: Readonly<FeatureSwitches> = Object.freeze(
	parseSwitches(null)
);

/**
 * The one way to read the switches: as `get` answers the endpoint (any GET
 * that gives its JSON). A read that fails, or cannot even start, hides every
 * switched section.
 */
export async function switchesFrom(
	get: (path: string) => Promise<unknown>
): Promise<FeatureSwitches> {
	try {
		return parseSwitches(await get(FEATURE_SWITCHES_PATH));
	} catch {
		return { ...SWITCHES_OFF };
	}
}

/**
 * True when `href` (path, query ignored) is a section a switch holds off. A
 * switch that is missing or not exactly `true` holds its section off.
 */
export function isHeldOffHref(
	href: string,
	switches: Partial<FeatureSwitches>
): boolean {
	const path = href.split(QUERY_OR_HASH)[0] ?? "";
	return FEATURE_SWITCH_KEYS.some(
		(key) =>
			switches[key] !== true &&
			FEATURE_SWITCH_PATHS[key].some(
				(base) => path === base || path.startsWith(`${base}/`)
			)
	);
}

/** The entries whose link leads somewhere: those under a switched-off section go. */
export const withoutHeldOff = <T extends { href: string }>(
	items: readonly T[],
	switches: FeatureSwitches
): T[] => items.filter((item) => !isHeldOffHref(item.href, switches));
