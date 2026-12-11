import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import type { NameTags } from "@hype/contracts/name-tags";
import type { TitleRef } from "@hype/contracts/titles-catalog";
import { ProfileModel } from "@hype/db";
import { isSteamId64 } from "@hype/db/lib/steamid";

import { flairRefOf } from "../flair/ref";
import { activeLoadoutPreset, loadNameTags } from "../inventory/name-tags";
import { titleRefOf } from "../titles/holders";
import type { StoredBirthday } from "./birthday";
import { BIRTHDAY_PROJECTION, isBirthdayToday } from "./birthday";
import { calculateLevel } from "./level";
import {
	CASE_INSENSITIVE,
	caseInsensitivePrefix,
	collatedPrefix,
	SEARCH_MAX_TIME_MS,
	withSearchSlot,
} from "./text-search";

const HEX_COLOR_RE = /^[0-9a-f]{6}$/iu;

/** Escape user input for a literal (case-insensitive) regex match — no wildcard DoS. */
export { escapeRegex } from "@hype/db/lib/text";

export interface UserSearchHit {
	avatar: string;
	/** True while it is this player's birthday (core/birthday.ts). */
	birthday: boolean;
	/** Equipped flair ids, null when nothing is worn (services/flair/ref.ts). */
	flair: FlairLoadout | null;
	/** Legacy public profile id (when imported). */
	legacyId: number | null;
	level: number;
	name: string;
	nameColor: string;
	steamId: string;
	/** Name tags of the active loadout preset (`toUserHits`; null when none). */
	tags?: NameTags | null;
	/** The title beside their name right now (titles/holders.ts), undefined without one. */
	title: TitleRef | undefined;
	userId: string;
	username: string | null;
}

interface ProfileLike {
	avatar?: string | null;
	birthday?: StoredBirthday | null;
	flair?: unknown;
	gameSettings?: unknown;
	legacyId?: unknown;
	name?: string | null;
	nameColor?: string | null;
	score?: number | null;
	settings?: { timezone?: string | null } | null;
	steamId: string;
	userId: unknown;
	username?: string | null;
}

export const toUserHit = (p: ProfileLike): UserSearchHit => ({
	avatar: p.avatar ?? "",
	birthday: isBirthdayToday(p),
	flair: flairRefOf(p),
	legacyId: typeof p.legacyId === "number" ? p.legacyId : null,
	level: calculateLevel(p.score ?? 0),
	name: p.name ?? "",
	nameColor: HEX_COLOR_RE.test(p.nameColor ?? "") ? (p.nameColor ?? "") : "",
	steamId: p.steamId,
	title: titleRefOf(p.userId) ?? undefined,
	userId: String(p.userId),
	username: p.username ?? null,
});

/** `toUserHit` for a list, with each player's name tags (one batched read). */
export async function toUserHits(
	profiles: ProfileLike[]
): Promise<UserSearchHit[]> {
	const tags = await loadNameTags(
		profiles.map((p) => ({
			preset: activeLoadoutPreset(p.gameSettings),
			userId: String(p.userId),
		}))
	);
	return profiles.map((p) => ({
		...toUserHit(p),
		tags: tags.get(String(p.userId)) ?? null,
	}));
}

/** Profile fields `toUserHit` / `toUserHits` read. */
export const USER_HIT_FIELDS = {
	avatar: 1,
	...BIRTHDAY_PROJECTION,
	flair: 1,
	"gameSettings.loadoutPreset": 1,
	legacyId: 1,
	name: 1,
	nameColor: 1,
	score: 1,
	steamId: 1,
	userId: 1,
	username: 1,
} as const;

/**
 * Player autocomplete (legacy search.php / search_mentions.php /
 * search_recipients.php): name or username starts with q (legacy: name
 * contains q — a full scan per keystroke), ORDER BY score DESC,
 * CHAR_LENGTH(name) ASC, LIMIT 5. Exact SteamID64 matches first.
 */
export async function searchUsers(
	q: string,
	limit = 5
): Promise<UserSearchHit[]> {
	const term = q.trim().slice(0, 64);
	if (!term) {
		return [];
	}
	const exact = isSteamId64(term)
		? await ProfileModel.find({ steamId: term })
				.select(USER_HIT_FIELDS)
				.limit(1)
				.lean()
		: [];
	// Prefix matches on name and username, each inside its own index range
	// (an unanchored /term/i scanned every profile per keystroke).
	const take = Math.max(limit * 4, 20);
	const [byName, byUsername] = await Promise.all([
		ProfileModel.find(caseInsensitivePrefix("name", term))
			.select(USER_HIT_FIELDS)
			.sort({ score: -1 })
			.limit(take)
			.maxTimeMS(SEARCH_MAX_TIME_MS)
			.lean(),
		ProfileModel.find({ username: collatedPrefix(term) })
			.collation(CASE_INSENSITIVE)
			.select(USER_HIT_FIELDS)
			.sort({ score: -1 })
			.limit(take)
			.maxTimeMS(SEARCH_MAX_TIME_MS)
			.lean(),
	]);
	const candidates = [...byName, ...byUsername];
	const seen = new Set<string>();
	const merged = [...exact, ...candidates].filter((p) => {
		if (seen.has(p.steamId)) {
			return false;
		}
		seen.add(p.steamId);
		return true;
	});
	const exactIds = new Set(exact.map((p) => p.steamId));
	merged.sort((a, b) => {
		const ea = exactIds.has(a.steamId) ? 0 : 1;
		const eb = exactIds.has(b.steamId) ? 0 : 1;
		return (
			ea - eb ||
			(b.score ?? 0) - (a.score ?? 0) ||
			(a.name ?? "").length - (b.name ?? "").length
		);
	});
	return toUserHits(merged.slice(0, limit));
}

/* ----------------------------- global search ------------------------------ */

export interface SearchResult {
	/** Short secondary text (e.g. "Lvl 12", "3/24 players"). */
	description?: string;
	href: string;
	id: string;
	image?: string;
	/** Players: the name tags they wear (`title` is the bare name). */
	tags?: NameTags | null;
	title: string;
}

export interface SearchSection {
	items: SearchResult[];
	key: string;
	title: string;
}

/**
 * A section of the global search. The legacy navbar search had five columns
 * (Servers, Players, Items, Activity, Forum). Core provides Players; the
 * packages owning servers / shop items / activity posts / forum threads
 * register their providers with `registerSearchProvider` from their route
 * module, so the search endpoint never has to know their models.
 */
export interface SearchProvider {
	key: string;
	/** Max results (legacy: servers ∞, players 5, items 7, activity 7, forum 5). */
	limit: number;
	order: number;
	search: (q: string, limit: number) => Promise<SearchResult[]>;
	title: string;
}

const providers = new Map<string, SearchProvider>();

export function registerSearchProvider(provider: SearchProvider): void {
	providers.set(provider.key, provider);
}

registerSearchProvider({
	key: "players",
	limit: 5,
	order: 20,
	search: async (q, limit) =>
		(await searchUsers(q, limit)).map((u) => ({
			description: `Lvl ${u.level} · ${u.steamId}`,
			href: `/u/${u.steamId}`,
			id: u.steamId,
			image: u.avatar,
			tags: u.tags ?? null,
			title: u.name,
		})),
	title: "Players",
});

/** Minimum query length (legacy navbar search: 3 characters). */
export const GLOBAL_SEARCH_MIN = 3;

export async function globalSearch(q: string): Promise<SearchSection[]> {
	const term = q.trim().slice(0, 64);
	if (term.length < GLOBAL_SEARCH_MIN) {
		return [];
	}
	const list = [...providers.values()].sort((a, b) => a.order - b.order);
	// A provider that fails or hits SEARCH_MAX_TIME_MS yields an empty section.
	const settled = await withSearchSlot(() =>
		Promise.allSettled(list.map((p) => p.search(term, p.limit)))
	);
	return list.map((p, i) => {
		const result = settled[i];
		return {
			items:
				result?.status === "fulfilled" ? result.value.slice(0, p.limit) : [],
			key: p.key,
			title: p.title,
		};
	});
}
