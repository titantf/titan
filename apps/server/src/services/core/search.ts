import { plainPlayerName } from "@hype/contracts/colour-codes";
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import type { NameTags } from "@hype/contracts/name-tags";
import {
	bestGroupsFirst,
	MATCH,
	matchScore,
} from "@hype/contracts/search-rank";
import type { TitleRef } from "@hype/contracts/titles-catalog";
import { ProfileModel } from "@hype/db";

import { flairRefOf, UNUSUAL_PROFILE_FIELD } from "../flair/ref";
import { activeLoadoutPreset, loadNameTags } from "../inventory/name-tags";
import { titleRefOf } from "../titles/holders";

import {
	BIRTHDAY_PROJECTION,
	isBirthdayToday,
	type StoredBirthday,
} from "./birthday";
import { codedPrefix, foldName, typedSteamId } from "./player-words";
import { levelTag, type ShownLevelSource } from "./shown-level";
import {
	CASE_INSENSITIVE,
	collatedPrefix,
	escapeText,
	FOLDED,
	foldedPrefix,
	orWhenSlow,
	SEARCH_MAX_TIME_MS,
	withSearchSlot,
} from "./text-search";

const HEX_COLOR_RE = /^[0-9a-f]{6}$/i;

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
	/** Rebirths so far; no name shows them (#1916). Absent without one. */
	rebirths?: number;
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
	plusUntil?: Date | null;
	rebirth?: ShownLevelSource["rebirth"];
	score?: number | null;
	settings?: { timezone?: string | null } | null;
	steamId: string;
	userId: unknown;
	username?: string | null;
	wardrobe?: unknown;
}

export const toUserHit = (p: ProfileLike): UserSearchHit => ({
	avatar: p.avatar ?? "",
	birthday: isBirthdayToday(p),
	flair: flairRefOf(p),
	legacyId: typeof p.legacyId === "number" ? p.legacyId : null,
	...levelTag(p),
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
	plusUntil: 1,
	rebirth: 1,
	score: 1,
	steamId: 1,
	[UNUSUAL_PROFILE_FIELD]: 1,
	userId: 1,
	username: 1,
} as const;

/**
 * Names that start with `term` when very many do ("a", "the"): sorting them
 * all by score takes too long, so this reads the players from the highest
 * score down until it has enough (soon, because the start is common), plus the
 * players named exactly that.
 */
export async function commonPrefixMatches(term: string, take: number) {
	const [exact, top] = await Promise.all([
		ProfileModel.find({ name: term })
			.collation(FOLDED)
			.select(USER_HIT_FIELDS)
			.limit(take)
			.maxTimeMS(SEARCH_MAX_TIME_MS)
			.lean(),
		orWhenSlow(
			() =>
				ProfileModel.find({
					name: { $options: "i", $regex: `^${escapeText(term)}` },
				})
					.hint({ score: -1, _id: 1 })
					.select(USER_HIT_FIELDS)
					.sort({ score: -1 })
					.limit(take)
					.maxTimeMS(SEARCH_MAX_TIME_MS)
					.lean()
					.exec(),
			() => []
		),
	]);
	return [...exact, ...top];
}

/**
 * The players whose whole name or username is `term`. The searches by start
 * keep the highest scores only, so among many names that start the same
 * ("max", "maxim", ...) they leave out the player who was typed in full.
 */
async function wholeNameMatches(term: string, take: number) {
	const found = await Promise.all([
		orWhenSlow(
			() =>
				ProfileModel.find({ name: term })
					.collation(FOLDED)
					.select(USER_HIT_FIELDS)
					.limit(take)
					.maxTimeMS(SEARCH_MAX_TIME_MS)
					.lean()
					.exec(),
			() => []
		),
		orWhenSlow(
			() =>
				ProfileModel.find({ username: term })
					.collation(CASE_INSENSITIVE)
					.select(USER_HIT_FIELDS)
					.limit(1)
					.maxTimeMS(SEARCH_MAX_TIME_MS)
					.lean()
					.exec(),
			() => []
		),
	]);
	return found.flat();
}

/** Most players read whose name starts with a colour code and then the term. */
const CODED_MAX = 100;

/**
 * Player autocomplete (legacy search.php / search_mentions.php /
 * search_recipients.php): name or username starts with q (legacy: name
 * contains q — a full scan per keystroke), ORDER BY score DESC,
 * CHAR_LENGTH(name) ASC, LIMIT 5. The player of a typed SteamID (any format,
 * or a profile link with it) first.
 */
export async function searchUsers(
	q: string,
	limit = 5
): Promise<UserSearchHit[]> {
	const term = q.trim().slice(0, 64);
	if (!term) {
		return [];
	}
	const steamId = typedSteamId(term);
	const exact = steamId
		? await ProfileModel.find({ steamId })
				.select(USER_HIT_FIELDS)
				.limit(1)
				.lean()
		: [];
	// Prefix matches on name and username, each inside its own index range
	// (an unanchored /term/i scanned every profile per keystroke).
	const take = Math.max(limit * 4, 20);
	const [whole, byName, byUsername, coloured] = await Promise.all([
		wholeNameMatches(term, take),
		// Case and accents ignored (`name_folded`): "jose" finds "José".
		orWhenSlow(
			() =>
				ProfileModel.find({ name: foldedPrefix(term) })
					.collation(FOLDED)
					.select(USER_HIT_FIELDS)
					.sort({ score: -1 })
					.limit(take)
					.maxTimeMS(SEARCH_MAX_TIME_MS)
					.lean()
					.exec(),
			() => commonPrefixMatches(term, take)
		),
		orWhenSlow(
			() =>
				ProfileModel.find({ username: collatedPrefix(term) })
					.collation(CASE_INSENSITIVE)
					.select(USER_HIT_FIELDS)
					.sort({ score: -1 })
					.limit(take)
					.maxTimeMS(SEARCH_MAX_TIME_MS)
					.lean()
					.exec(),
			() => []
		),
		// "<#ef8141>Quill" is shown as "Quill". Not sorted: a sort by score could
		// make this read every player from the highest score down.
		orWhenSlow(
			() =>
				ProfileModel.find(codedPrefix(term))
					.select(USER_HIT_FIELDS)
					.limit(CODED_MAX)
					.maxTimeMS(SEARCH_MAX_TIME_MS)
					.lean()
					.exec(),
			() => []
		),
	]);
	const candidates = [...whole, ...byName, ...byUsername, ...coloured];
	const seen = new Set<string>();
	const merged = [...exact, ...candidates].filter((p) => {
		if (seen.has(p.steamId)) {
			return false;
		}
		seen.add(p.steamId);
		return true;
	});
	const exactIds = new Set(exact.map((p) => p.steamId));
	// Best matches first (#1224): the SteamID typed, then the one player whose
	// username it is (many can share a name, and would push that player off the
	// list, #4689), then the players of exactly that name, then the rest by score.
	const typed = foldName(term);
	const rank = (p: (typeof merged)[number]) => {
		if (exactIds.has(p.steamId)) {
			return 0;
		}
		if (foldName(p.username) === typed) {
			return 1;
		}
		return foldName(p.name) === typed ? 2 : 3;
	};
	merged.sort(
		(a, b) =>
			rank(a) - rank(b) ||
			(b.score ?? 0) - (a.score ?? 0) ||
			(a.name ?? "").length - (b.name ?? "").length
	);
	return toUserHits(merged.slice(0, limit));
}

/* ----------------------------- global search ------------------------------ */

export interface SearchResult {
	/** Short secondary text (e.g. "Lvl 12", "3/24 players"). */
	description?: string;
	href: string;
	id: string;
	image?: string;
	/** Items: the rarity and type, for the item tile. */
	item?: { quality: string; type: string };
	/**
	 * How well its name fits what was typed (contracts/search-rank): sections and
	 * the site's own pages are put in one order by it. Without one it counts as
	 * found in the text only.
	 */
	score?: number;
	/** Players: the name tags they wear (`title` is the bare name). */
	tags?: NameTags | null;
	title: string;
}

export interface SearchSection {
	/** It could not be searched just now: what it has is not known. */
	failed?: true;
	items: SearchResult[];
	key: string;
	title: string;
}

/**
 * A section of the global search. Core provides Players; everything else on
 * the site registers its own (./search-providers.ts and ./search-sources-*.ts),
 * so the search endpoint never has to know their models. Sections come back
 * with the best match first; `order` settles equal ones.
 */
export interface SearchProvider {
	key: string;
	/** Max results. */
	limit: number;
	order: number;
	/** `viewerId` is the signed-in player (null when signed out). */
	search: (
		q: string,
		limit: number,
		viewerId: string | null
	) => Promise<SearchResult[]>;
	title: string;
}

const providers = new Map<string, SearchProvider>();

export function registerSearchProvider(provider: SearchProvider): void {
	providers.set(provider.key, provider);
}

/**
 * A player gives way to a page or an item that fits as well (#819): somebody
 * is named after nearly every word of the site.
 */
const PLAYER_COST = 15;

/**
 * A player as a global search row for what was typed; `note` leads the
 * description ("Online · Friends").
 */
export const toPlayerResult = (
	u: UserSearchHit,
	typed: string,
	note?: string | null
): SearchResult => ({
	description: `${note ? `${note} · ` : ""}Lvl ${u.level} · ${u.steamId}`,
	href: `/u/${u.steamId}`,
	id: u.steamId,
	image: u.avatar,
	score: Math.max(
		MATCH.text,
		matchScore(typedSteamId(typed) ?? typed, plainPlayerName(u.name), [
			u.username ?? "",
			u.steamId,
		]) - PLAYER_COST
	),
	tags: u.tags ?? null,
	title: plainPlayerName(u.name) || u.steamId,
});

// Signed out. social/player-suggestions.ts replaces this section with one
// ranked for the viewer (#1056).
registerSearchProvider({
	key: "players",
	limit: 5,
	order: 20,
	search: async (q, limit) =>
		(await searchUsers(q, limit)).map((u) => toPlayerResult(u, q)),
	title: "Players",
});

/** One section on its own, for the pickers that find a kind of page (#1757). */
export const searchSection = async (
	key: string,
	q: string,
	limit: number,
	viewerId: string | null
): Promise<SearchResult[]> =>
	(await providers.get(key)?.search(q, limit, viewerId)) ?? [];

/** Minimum query length: "hl", "q3" and two-letter guild tags are searches too. */
export const GLOBAL_SEARCH_MIN = 2;

export async function globalSearch(
	q: string,
	viewerId: string | null = null
): Promise<SearchSection[]> {
	const term = q.trim().slice(0, 64);
	if (term.length < GLOBAL_SEARCH_MIN) {
		return [];
	}
	const list = [...providers.values()].sort((a, b) => a.order - b.order);
	// A provider that fails or hits SEARCH_MAX_TIME_MS yields an empty section
	// that says so (#5825).
	const settled = await withSearchSlot(() =>
		Promise.allSettled(list.map((p) => p.search(term, p.limit, viewerId)))
	);
	return bestGroupsFirst(
		list.map((p, i) => {
			const result = settled[i];
			const section = { key: p.key, title: p.title };
			return result?.status === "fulfilled"
				? { ...section, items: result.value.slice(0, p.limit) }
				: { ...section, failed: true as const, items: [] };
		})
	);
}
