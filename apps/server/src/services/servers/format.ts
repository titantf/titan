// Pure helpers ported from the legacy server browser (load_servers.php,
// load_topservers.php, save_server_stat.php, inc/functions.php).

import { bareMap } from "@hype/contracts/server-rotation";
import { seedingTarget } from "@hype/contracts/servers";
import type { StaffServerPlace } from "@hype/contracts/staff-server-place";
import { z } from "zod";

/** The display name of a server, shared with the web. */
export { cleanServerName as cleanHostname } from "@hype/contracts/server-name";

/** ISO string of a date (or date string), null when absent. */
const ucfirst = (s: string) => (s ? s[0]?.toUpperCase() + s.slice(1) : s);

const TRAILING_SLASH_RE = /\/$/;

/** A map's .bsp.bz2 on the servers' FastDL; null when no FastDL is set. */
export const mapDownloadUrl = (
	fastDlBaseUrl: string,
	map: string
): string | null =>
	fastDlBaseUrl
		? `${fastDlBaseUrl.replace(TRAILING_SLASH_RE, "")}/${map}.bsp.bz2`
		: null;

/**
 * "cp_dust_bowl" → "Dust Bowl" (drop the gamemode prefix, ucfirst the rest),
 * without the folder and id of a Workshop map.
 */
export function prettyMapName(name: string): string {
	const map = bareMap(name);
	const parts = map.split("_");
	if (parts.length > 1) {
		return parts.slice(1).map(ucfirst).join(" ");
	}
	return ucfirst(map);
}

/** "mvm_mannworks_advanced" mission → "Mvm Mannworks Advanced"; "" → "". */
export const prettyMissionName = (mission: string): string =>
	mission ? mission.split("_").map(ucfirst).join(" ") : "";

/** Legacy CalculateLevel (one implementation: services/core/level). */
export { calculateLevel } from "../core/level";

/** Legacy `?region=` slugs (/servers/asia …) → heartbeat_nodes.region_id. */
export const REGION_SLUGS = {
	asia: "SEA",
	au: "AU",
	br: "BR",
	eu: "EU",
	hk: "HK",
	ru: "RU",
	uk: "UK",
	us: "US",
} as const;
export type RegionSlug = keyof typeof REGION_SLUGS;

/** Section titles of the legacy browser, by region_id. */
export const REGION_TITLES: Record<string, string> = {
	AU: "Australia (Sydney)",
	BR: "South America (Brazil)",
	EU: "Europe",
	HK: "Hong Kong",
	RU: "Russia",
	SEA: "Southeast Asia (Singapore)",
	UK: "United Kingdom (London)",
	US: "North America (United States)",
};

/** Legacy 'Seeding Enabled (+50% XP)' rule (load_servers_old.php). */
export function isSeeding(map: string, humans: number): boolean {
	return humans < seedingTarget(map);
}

/** Team id → label (2 RED, 3 BLU, else spectating). */
export const teamName = (team: number): "red" | "blu" | "spectator" => {
	if (team === 2) {
		return "red";
	}
	if (team === 3) {
		return "blu";
	}
	return "spectator";
};

/** "host:port" → { host, port } (port defaults to 27015). */
export function splitAddress(address: string): { host: string; port: number } {
	const idx = address.lastIndexOf(":");
	if (idx <= 0) {
		return { host: address, port: 27_015 };
	}
	const port = Number(address.slice(idx + 1));
	return {
		host: address.slice(0, idx),
		port: Number.isInteger(port) && port > 0 && port < 65_536 ? port : 27_015,
	};
}

/**
 * Countries outside Southeast Asia, by the registry's codes (`NY`, `LA` and
 * the like are places in the United States), and their browser region.
 */
const COUNTRY_REGIONS: Readonly<Record<string, string>> = {
	AU: "AU",
	BR: "BR",
	CA: "US",
	DE: "EU",
	FI: "EU",
	FR: "EU",
	GB: "UK",
	HK: "HK",
	IL: "US",
	LA: "US",
	NL: "EU",
	NY: "US",
	PL: "EU",
	RU: "RU",
	SE: "EU",
	TX: "US",
	UK: "UK",
	US: "US",
	VA: "US",
	WA: "US",
};

/**
 * The region a server is listed under. SEA is what a registry row gets when
 * nobody picks one, so there the country decides: a server in Hong Kong is on
 * the Hong Kong page. Any other region was picked and stays.
 */
export const serverRegion = (s: {
	countryId?: string | null;
	region?: string | null;
}): string => {
	const region = s.region || "SEA";
	return region === "SEA"
		? (COUNTRY_REGIONS[(s.countryId ?? "").trim().toUpperCase()] ?? region)
		: region;
};

/** Month start (server local time like PHP strtotime('first day of this month') 00:00). */
export function startOfMonth(now = new Date()): Date {
	return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** `host[:port]` — what `steam://connect/` accepts (GameServer.alias / address). */
export const CONNECT_TARGET_RE = /^[\w.-]+(:\d{1,5})?$/;

/** Admin form field: the connect alias is a `host[:port]` or empty (→ address). */
export const connectAliasSchema = z
	.string()
	.trim()
	.max(255)
	.refine((v) => v === "" || CONNECT_TARGET_RE.test(v), {
		message: "Use host[:port] (the connect target) or leave empty",
	});

/**
 * The steam://connect target of a server: its alias when that is a
 * connectable `host[:port]`, otherwise its address. Legacy (and demo) rows
 * may hold a display name in `alias`, which would make a broken link.
 */
export const connectTarget = (s: { address: string; alias?: string | null }) =>
	s.alias && CONNECT_TARGET_RE.test(s.alias) ? s.alias : s.address;

/** The registry fields `staffPlace` reads. */
export const STAFF_PLACE_FIELDS = "address alias countryId flagId region";

/** Response fields of `staffPlace`, for the admin routes' schemas. */
export const staffPlaceShape = {
	address: z.string(),
	countryId: z.string(),
	flagId: z.string(),
	name: z.string(),
	region: z.string(),
};

/**
 * Who a game server is on the staff lists (titantf/titan#951): its name, its
 * country and the region it is listed under on the public browser, and the
 * address as the small print. The name is the registry's display name
 * (`alias`, "titan.tf HK 2 | MvM"), else what the server calls itself, else
 * its address. The live hostname comes second because servers of one game
 * mode share it ("Machine Attacks").
 */
export function staffPlace(
	s: {
		address: string;
		alias?: string | null;
		countryId?: string | null;
		flagId?: string | null;
		region?: string | null;
	},
	hostname?: string | null
): StaffServerPlace {
	const alias = s.alias?.trim() ?? "";
	const named = alias && !CONNECT_TARGET_RE.test(alias) ? alias : "";
	const address = connectTarget(s);
	return {
		address,
		countryId: (s.countryId ?? "").trim().toUpperCase(),
		flagId: (s.flagId ?? "").trim().toLowerCase(),
		name: named || hostname?.trim() || address,
		region: serverRegion(s),
	};
}

/** Staff list order: by region, then name ("HK" before "HK 2"). */
export const byPlace = (
	a: Pick<StaffServerPlace, "name" | "region">,
	b: Pick<StaffServerPlace, "name" | "region">
): number =>
	a.region.localeCompare(b.region) ||
	a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" });
