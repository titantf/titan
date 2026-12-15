import { cleanServerName } from "@hype/contracts/server-name";

import type { ServerView } from "./types";

const ISO2_RE = /^[A-Z]{2}$/;

/** Two-letter code → flag emoji ("uk" → 🇬🇧, unknown → 🌐). */
export function flagEmoji(code: string | null | undefined): string {
	const upper = (code ?? "").trim().toUpperCase();
	const iso = upper === "UK" ? "GB" : upper;
	if (!ISO2_RE.test(iso)) {
		return "🌐";
	}
	return String.fromCodePoint(
		...[...iso].map((ch) => 0x1_f1_e6 + ch.charCodeAt(0) - 65)
	);
}

/** Legacy region filters (/servers/<slug>), their labels and full names. */
export const REGIONS = [
	{ flag: "🌐", id: "ALL", label: "All", name: "All regions", slug: "" },
	{
		flag: "🇸🇬",
		id: "SEA",
		label: "SEA",
		name: "Southeast Asia",
		slug: "asia",
	},
	{ flag: "🇭🇰", id: "HK", label: "HK", name: "Hong Kong", slug: "hk" },
	{ flag: "🇪🇺", id: "EU", label: "EU", name: "Europe", slug: "eu" },
	{ flag: "🇺🇸", id: "US", label: "US", name: "North America", slug: "us" },
	{ flag: "🇧🇷", id: "BR", label: "BR", name: "South America", slug: "br" },
	{ flag: "🇬🇧", id: "UK", label: "UK", name: "United Kingdom", slug: "uk" },
	{ flag: "🇦🇺", id: "AU", label: "AU", name: "Australia", slug: "au" },
	{ flag: "🇷🇺", id: "RU", label: "RU", name: "Russia", slug: "ru" },
] as const;

/** "Hong Kong" from a registry region id; an unknown id as it is. */
export function regionName(id: string): string {
	const region = REGIONS.find((r) => r.id === id && r.slug !== "");
	return region ? region.name : id || "-";
}

/** "Hong Kong", "the United Kingdom": a region page's place in a sentence. */
export function regionPlace(slug: string): string | null {
	const region = REGIONS.find((r) => r.slug === slug && r.slug !== "");
	return region?.id === "UK" ? `the ${region.name}` : (region?.name ?? null);
}

export const REGION_SLUGS = new Set<string>([
	"asia",
	"hk",
	"eu",
	"us",
	"br",
	"uk",
	"au",
	"ru",
	"dev",
]);

/** What a server is called, up or down: the same cleaned name, else its address. */
export const serverName = (
	server: Pick<ServerView, "address" | "alias" | "state">
): string =>
	server.state?.hostname || cleanServerName(server.alias) || server.address;

/** The server's own page. */
export const serverHref = (server: Pick<ServerView, "serverId">): string =>
	`/servers/${server.serverId}`;

/** Steam profile link for a SteamID64. */
export const steamProfile = (steamId: string) =>
	`https://steamcommunity.com/profiles/${steamId}`;

/** "Medic" from "medic". */
export const titleCase = (s: string) =>
	s ? s[0]?.toUpperCase() + s.slice(1) : s;
