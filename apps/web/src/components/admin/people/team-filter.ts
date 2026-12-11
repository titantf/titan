/** Search and order of the team page. The team is loaded whole, so both run in the browser. */
import type { StaffRow } from "@hype/contracts/admin";

export const TEAM_SORTS = ["name", "ends"] as const;
export type TeamSort = (typeof TEAM_SORTS)[number];

export const TEAM_SORT_OPTIONS: { label: string; value: TeamSort }[] = [
	{ label: "Name A to Z", value: "name" },
	{ label: "Ending soonest", value: "ends" },
];

export const teamSortOf = (value: string): TeamSort =>
	TEAM_SORTS.find((s) => s === value) ?? "name";

/** Words a role can be found by ("owner" finds root, "moderator" finds mod). */
const ROLE_WORDS: Record<string, string> = {
	admin: "admin admins",
	mod: "mod moderator moderators",
	root: "root owner owners",
};

// BigInt() calls, not literals: the web app compiles to ES2018 (BigInt literals need ES2020).
const STEAM_ID64_BASE = BigInt("76561197960265728");
const STEAM3_RE = /^\[?U:1:(?<accountId>\d{1,10})\]?$/iu;
const STEAM2_RE = /^[Ss][Tt][Ee][Aa][Mm]_[0-5]:(?<y>[01]):(?<z>\d{1,10})$/u;
const SPACES_RE = /\s+/u;

/** "[U:1:39738593]" or "STEAM_0:1:19869296" → SteamID64; anything else → null. */
export function steamId64From(text: string): string | null {
	const value = text.trim();
	const steam3 = STEAM3_RE.exec(value);
	if (steam3) {
		return String(STEAM_ID64_BASE + BigInt(steam3[1] ?? "0"));
	}
	const steam2 = STEAM2_RE.exec(value);
	if (steam2) {
		const account =
			BigInt(steam2[2] ?? "0") * BigInt(2) + BigInt(steam2[1] ?? "0");
		return String(STEAM_ID64_BASE + account);
	}
	return null;
}

/**
 * Members matching a search: every word must be found in the name, the
 * nickname, the SteamID64 or the role. A whole SteamID in another format
 * ("[U:1:…]", "STEAM_0:…") finds its player too. Empty search keeps everyone.
 */
export function filterTeam(members: StaffRow[], search: string): StaffRow[] {
	const text = search.trim().toLowerCase();
	if (!text) {
		return members;
	}
	const steamId = steamId64From(text);
	if (steamId) {
		return members.filter((m) => m.steamId === steamId);
	}
	const words = text.split(SPACES_RE);
	return members.filter((m) => {
		const haystack = [
			m.name,
			m.nickname,
			m.steamId,
			...m.role.split(",").map((r) => ROLE_WORDS[r.trim()] ?? r),
		]
			.join(" ")
			.toLowerCase();
		return words.every((word) => haystack.includes(word));
	});
}

const byName = new Intl.Collator("en", { sensitivity: "base" });

const endOf = (member: StaffRow): number =>
	member.expiresAt
		? new Date(member.expiresAt).getTime()
		: Number.POSITIVE_INFINITY;

/** A new array in the chosen order. "ends": soonest first, permanent roles last. */
export function sortTeam(members: StaffRow[], sort: TeamSort): StaffRow[] {
	const named = (a: StaffRow, b: StaffRow) =>
		byName.compare(a.name, b.name) || a.id.localeCompare(b.id);
	return members.toSorted((a, b) => {
		if (sort === "ends") {
			const [endA, endB] = [endOf(a), endOf(b)];
			if (endA !== endB) {
				return endA < endB ? -1 : 1;
			}
		}
		return named(a, b);
	});
}
