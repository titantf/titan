import type { ServerView } from "./types";

const ISO2_RE = /^[A-Z]{2}$/u;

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

/** Legacy region filters (/servers/<slug>) and their labels. */
export const REGIONS = [
	{ flag: "🌐", id: "ALL", label: "All", slug: "" },
	{ flag: "🇸🇬", id: "SEA", label: "SEA", slug: "asia" },
	{ flag: "🇪🇺", id: "EU", label: "EU", slug: "eu" },
	{ flag: "🇺🇸", id: "US", label: "US", slug: "us" },
	{ flag: "🇧🇷", id: "BR", label: "BR", slug: "br" },
	{ flag: "🇬🇧", id: "UK", label: "UK", slug: "uk" },
	{ flag: "🇦🇺", id: "AU", label: "AU", slug: "au" },
	{ flag: "🇷🇺", id: "RU", label: "RU", slug: "ru" },
] as const;

export const REGION_SLUGS = new Set<string>([
	"asia",
	"eu",
	"us",
	"br",
	"uk",
	"au",
	"ru",
	"dev",
]);

/** What a server is called: its live hostname, else its alias or address. */
export const serverName = (
	server: Pick<ServerView, "address" | "alias" | "state">
): string => server.state?.hostname || server.alias || server.address;

/** The server's own page. */
export const serverHref = (server: Pick<ServerView, "serverId">): string =>
	`/servers/${server.serverId}`;

/** Steam profile link for a SteamID64. */
export const steamProfile = (steamId: string) =>
	`https://steamcommunity.com/profiles/${steamId}`;

/** "Medic" from "medic". */
export const titleCase = (s: string) =>
	s ? s[0]?.toUpperCase() + s.slice(1) : s;
