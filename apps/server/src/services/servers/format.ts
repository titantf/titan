// Pure helpers ported from the legacy server browser (load_servers.php,
// load_topservers.php, save_server_stat.php, inc/functions.php).

import { seedingTarget } from "@hype/contracts/servers";
import { z } from "zod";

const HOSTNAME_PREFIXES = [
	/Titan\.TF.*[|-] /iu,
	/Attack on Teufort Official Server.*[|-] /u,
	/WINNER\.TF.*[|-] /u,
];
// biome-ignore lint/suspicious/noControlCharactersInRegex: legacy stripped the \x01 SourceMod colour byte
const HOSTNAME_STRIP = /[◄►✦\u0001]/gu;

/**
 * Legacy hostname cleanup: "| AOT" → "/ AOT", strip the network prefixes
 * ("Titan.TF ... | ", "Attack on Teufort Official Server ... | ",
 * "WINNER.TF ... | "), decorative ◄ ► ✦ and the \x01 colour byte, trim.
 * (PHP applied the prefix regexes in order, each greedy up to the last "| "/"- ".)
 */
export function cleanHostname(hostname: string): string {
	let out = hostname.replaceAll("| AOT", "/ AOT");
	for (const re of HOSTNAME_PREFIXES) {
		out = out.replace(re, "");
	}
	return out.replace(HOSTNAME_STRIP, "").trim();
}

/** ISO string of a date (or date string), null when absent. */
export const isoOrNull = (
	d: Date | string | null | undefined
): string | null => (d ? new Date(d).toISOString() : null);

const ucfirst = (s: string) => (s ? s[0]?.toUpperCase() + s.slice(1) : s);

const TRAILING_SLASH_RE = /\/$/u;

/** A map's .bsp.bz2 on the servers' FastDL; null when no FastDL is set. */
export const mapDownloadUrl = (
	fastDlBaseUrl: string,
	map: string
): string | null =>
	fastDlBaseUrl
		? `${fastDlBaseUrl.replace(TRAILING_SLASH_RE, "")}/${map}.bsp.bz2`
		: null;

/** "cp_dust_bowl" → "Dust Bowl" (drop the gamemode prefix, ucfirst the rest). */
export function prettyMapName(map: string): string {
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

/** Month start (server local time like PHP strtotime('first day of this month') 00:00). */
export function startOfMonth(now = new Date()): Date {
	return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** `host[:port]` — what `steam://connect/` accepts (GameServer.alias / address). */
export const CONNECT_TARGET_RE = /^[\w.-]+(?::\d{1,5})?$/u;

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
