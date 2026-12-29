// One player ranking for every player search and picker (#1056). Before
// anything is typed: the viewer's recent contacts (./contacts.ts), then the
// players online now. While typing: the best matches (the SteamID or exact
// name typed) stay first, and among the rest contacts and online players come
// first. Online means on the site in the last 10 minutes or in game on a live
// server; a private profile never shows as online and is never suggested
// only for being online.
import { ProfileModel } from "@hype/db";
import { tryToSteamId64 } from "@hype/db/lib/steamid";

import { bannedAmong } from "../core/bans";
import {
	registerSearchProvider,
	searchUsers,
	toPlayerResult,
	toUserHits,
	USER_HIT_FIELDS,
	type UserSearchHit,
} from "../core/search";
import { withSearchSlot } from "../core/text-search";
import { type LiveCrowd, liveCrowd } from "../servers/live-state/read";
import { blockedEitherWay } from "./block-checks";
import { type Contact, recentContacts } from "./contacts";
import { ONLINE_WINDOW_MS } from "./directory";

/** What a picker shows beside a suggested or matched player. */
export interface PlayerSignal {
	/** Newest interaction (ISO), or null. */
	at: string | null;
	/** Online, and AFK in the game (#200). Absent when not. */
	away?: boolean;
	online: boolean;
	/** Ranking score: interaction score plus the online boost. */
	rank: number;
	/** Why they are suggested ("Commented on your post"), or null. */
	reason: string | null;
}

/** Profile fields the ranking reads, on top of the search hit fields. */
export const RANK_FIELDS = {
	...USER_HIT_FIELDS,
	lastSeenWebAt: 1,
	"settings.privateProfile": 1,
} as const;

export interface RankProfile {
	avatar?: string | null;
	lastSeenWebAt?: Date | null;
	name?: string | null;
	settings?: {
		privateProfile?: boolean | null;
		timezone?: string | null;
	} | null;
	steamId: string;
	userId: { toString: () => string };
	username?: string | null;
}

/** Added to a contact who is online now. */
export const ONLINE_BOOST = 25;
/** What being online alone is worth (above offline strangers). */
export const ONLINE_ONLY = 5;
/** Contacts looked at for suggestions and name matches. */
const CONTACTS_USED = 100;
/** The in-game player lists are read at most this often. */
const LIVE_TTL_MS = 15_000;

let liveCache: { at: number; crowd: Promise<LiveCrowd> } | null = null;

/** Who is in game on a live server now (cached 15 s). */
function inGameNow(now: Date): Promise<LiveCrowd> {
	if (!liveCache || now.getTime() - liveCache.at > LIVE_TTL_MS) {
		liveCache = {
			at: now.getTime(),
			crowd: liveCrowd(now).catch(() => ({
				away: new Set<string>(),
				ids: new Set<string>(),
			})),
		};
	}
	return liveCache.crowd;
}

export function isOnline(
	p: RankProfile,
	inGame: ReadonlySet<string>,
	now: Date
): boolean {
	if (p.settings?.privateProfile) {
		return false;
	}
	const seen = p.lastSeenWebAt?.getTime() ?? 0;
	return now.getTime() - seen < ONLINE_WINDOW_MS || inGame.has(p.steamId);
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** "just now", "5m ago", "2h ago", "3d ago", "2w ago". */
export function agoText(at: Date, now: Date): string {
	const ms = Math.max(0, now.getTime() - at.getTime());
	if (ms < MINUTE_MS) {
		return "just now";
	}
	if (ms < HOUR_MS) {
		return `${Math.floor(ms / MINUTE_MS)}m ago`;
	}
	if (ms < DAY_MS) {
		return `${Math.floor(ms / HOUR_MS)}h ago`;
	}
	if (ms < 14 * DAY_MS) {
		return `${Math.floor(ms / DAY_MS)}d ago`;
	}
	return `${Math.floor(ms / (7 * DAY_MS))}w ago`;
}

/** The reason a row shows, with its time when it is an event. */
export function reasonText(
	contact: Contact | undefined,
	now: Date
): string | null {
	if (!contact) {
		return null;
	}
	return contact.reasonAt
		? `${contact.reason} ${agoText(contact.reasonAt, now)}`
		: contact.reason;
}

export function signalOf(
	contact: Contact | undefined,
	online: boolean,
	now: Date = new Date()
): PlayerSignal {
	let boost = 0;
	if (online) {
		boost = contact ? ONLINE_BOOST : ONLINE_ONLY;
	}
	return {
		at: contact?.at ? contact.at.toISOString() : null,
		online,
		reason: reasonText(contact, now),
		rank: (contact?.score ?? 0) + boost,
	};
}

const MARKS_RE = /\p{M}+/gu;
const fold = (s: string) =>
	s.normalize("NFD").replace(MARKS_RE, "").toLowerCase().trim();

/** 0 for the SteamID or exact name typed, 1 for every other match. */
export function matchTier(p: RankProfile, q: string): number {
	const typed = fold(q);
	if (!typed) {
		return 1;
	}
	const steamId = tryToSteamId64(q.trim());
	if (steamId && p.steamId === steamId) {
		return 0;
	}
	return fold(p.name ?? "") === typed || fold(p.username ?? "") === typed
		? 0
		: 1;
}

/** True when a name or username starts with what was typed (case and accents ignored). */
export function nameStarts(p: RankProfile, q: string): boolean {
	const typed = fold(q);
	return (
		typed.length > 0 &&
		(fold(p.name ?? "").startsWith(typed) ||
			fold(p.username ?? "").startsWith(typed))
	);
}

/** Stable sort: tier first, then rank, then the order the rows came in. */
export function rankRows<T>(
	rows: T[],
	signalOfRow: (row: T) => PlayerSignal,
	tierOf: (row: T) => number = () => 0
): T[] {
	return rows
		.map((row, i) => ({ i, row, s: signalOfRow(row), t: tierOf(row) }))
		.sort((a, b) => a.t - b.t || b.s.rank - a.s.rank || a.i - b.i)
		.map((r) => r.row);
}

export interface RankedPlayers {
	profiles: RankProfile[];
	signals: Map<string, PlayerSignal>;
}

export function signalsFor(
	profiles: RankProfile[],
	contacts: Contact[],
	crowd: LiveCrowd,
	now: Date
): Map<string, PlayerSignal> {
	const byId = new Map(contacts.map((c) => [c.userId, c]));
	const signals = new Map<string, PlayerSignal>();
	for (const p of profiles) {
		const id = String(p.userId);
		const online = isOnline(p, crowd.ids, now);
		signals.set(id, {
			...signalOf(byId.get(id), online, now),
			...(online && crowd.away.has(p.steamId) ? { away: true } : {}),
		});
	}
	return signals;
}

const unique = (profiles: RankProfile[], selfId: string) => {
	const seen = new Set([selfId]);
	return profiles.filter((p) => {
		const id = String(p.userId);
		if (seen.has(id)) {
			return false;
		}
		seen.add(id);
		return true;
	});
};

/**
 * The empty picker: the viewer's contacts and the players online now, best
 * first. Never the viewer and never a banned player.
 */
export async function suggestPlayers(
	viewerId: string,
	limit: number,
	now = new Date()
): Promise<RankedPlayers> {
	const [contacts, crowd] = await Promise.all([
		recentContacts(viewerId, now),
		inGameNow(now),
	]);
	const top = contacts.slice(0, Math.max(limit * 3, 24));
	const recentSince = new Date(now.getTime() - ONLINE_WINDOW_MS);
	const fill = limit * 2 + 1;
	const [known, onSite, inServer] = await Promise.all([
		top.length > 0
			? ProfileModel.find({ userId: { $in: top.map((c) => c.userId) } })
					.select(RANK_FIELDS)
					.lean<RankProfile[]>()
			: [],
		// The { lastSeenWebAt: -1, _id: -1 } index: no blocking sort.
		ProfileModel.find({
			lastSeenWebAt: { $gte: recentSince },
			"settings.privateProfile": { $ne: true },
		})
			.select(RANK_FIELDS)
			.sort("-lastSeenWebAt -_id")
			.limit(fill)
			.lean<RankProfile[]>(),
		crowd.ids.size > 0
			? ProfileModel.find({
					"settings.privateProfile": { $ne: true },
					steamId: { $in: [...crowd.ids].slice(0, fill) },
				})
					.select(RANK_FIELDS)
					.lean<RankProfile[]>()
			: [],
	]);
	const pool = unique([...known, ...onSite, ...inServer], viewerId);
	const [banned, blocked] = await Promise.all([
		bannedAmong(
			pool.map((p) => ({ steamId: p.steamId, userId: String(p.userId) })),
			now
		),
		blockedEitherWay(
			viewerId,
			pool.map((p) => String(p.userId))
		),
	]);
	const allowed = pool.filter(
		(p, i) => !(banned[i] || blocked.has(String(p.userId)))
	);
	const signals = signalsFor(allowed, contacts, crowd, now);
	const seenAt = (p: RankProfile) => p.lastSeenWebAt?.getTime() ?? 0;
	const profiles = allowed
		.map((p) => ({ p, s: signals.get(String(p.userId)) }))
		.filter(({ s }) => s && s.rank > 0)
		.sort(
			(a, b) => (b.s?.rank ?? 0) - (a.s?.rank ?? 0) || seenAt(b.p) - seenAt(a.p)
		)
		.slice(0, limit)
		.map(({ p }) => p);
	return { profiles, signals };
}

/**
 * Ranks the matches of a typed search for the viewer. `matchIds` are the
 * user ids the search found, in its order; contacts whose name starts with
 * `q` join them. The SteamID or exact name typed stays first, then contacts
 * and online players, then the search's own order.
 */
export async function rankMatches(
	viewerId: string,
	q: string,
	matchIds: string[],
	limit: number,
	now = new Date()
): Promise<RankedPlayers> {
	const [contacts, crowd] = await Promise.all([
		recentContacts(viewerId, now),
		inGameNow(now),
	]);
	const contactIds = contacts.slice(0, CONTACTS_USED).map((c) => c.userId);
	const ids = [...new Set([...matchIds, ...contactIds])];
	const rows =
		ids.length > 0
			? await ProfileModel.find({ userId: { $in: ids } })
					.select(RANK_FIELDS)
					.lean<RankProfile[]>()
			: [];
	const found = new Set(matchIds);
	const byId = new Map(rows.map((p) => [String(p.userId), p]));
	const ordered = [
		...matchIds.flatMap((id) => byId.get(id) ?? []),
		...contactIds.flatMap((id) => {
			const p = byId.get(id);
			return p && !found.has(id) && nameStarts(p, q) ? [p] : [];
		}),
	];
	// The viewer may look themselves up; only suggestions leave them out.
	// Players blocked either way never show (#1056).
	const blocked = await blockedEitherWay(
		viewerId,
		ordered.map((p) => String(p.userId))
	);
	const pool = unique(ordered, "").filter(
		(p) => !blocked.has(String(p.userId))
	);
	const signals = signalsFor(pool, contacts, crowd, now);
	const none = signalOf(undefined, false);
	const profiles = rankRows(
		pool,
		(p) => signals.get(String(p.userId)) ?? none,
		(p) => matchTier(p, q)
	).slice(0, limit);
	return { profiles, signals };
}

/**
 * User ids for the pickers that rank with `rankMatches` (gifts, guild
 * invites): the player of a typed SteamID in any format, or those whose name
 * or username starts with `q`. The site's own search, so it stays inside an
 * index: "contains" read every player for a rare or misspelt name.
 */
export async function matchingUserIds(
	q: string,
	limit: number
): Promise<string[]> {
	const hits = await withSearchSlot(() =>
		searchUsers(tryToSteamId64(q) ?? q, limit)
	);
	return hits.map((h) => h.userId);
}

/** A player search hit with why and whether they are online. */
export type SuggestedUserHit = UserSearchHit & {
	at: string | null;
	away?: boolean;
	online: boolean;
	reason: string | null;
};

async function toSuggestedHits(
	ranked: RankedPlayers
): Promise<SuggestedUserHit[]> {
	const hits = await toUserHits(ranked.profiles);
	return hits.map((h) => {
		const s = ranked.signals.get(h.userId);
		return {
			...h,
			at: s?.at ?? null,
			...(s?.away ? { away: true } : {}),
			online: s?.online ?? false,
			reason: s?.reason ?? null,
		};
	});
}

/** The short note a search row shows: "Online · Friends", "Away", "Liked your post". */
export function signalNote(s: {
	away?: boolean;
	online: boolean;
	reason: string | null;
}): string | null {
	const presence = s.away ? "Away" : "Online";
	return (
		[s.online ? presence : null, s.reason].filter(Boolean).join(" · ") || null
	);
}

/** Matches the search reads before ranking (more than it returns). */
const SEARCH_POOL = 10;

/**
 * Player autocomplete for a signed-in viewer: with no query their contacts
 * and online players, otherwise the name search ranked for them.
 */
export async function searchUsersFor(
	viewerId: string,
	q: string,
	limit: number,
	now = new Date()
): Promise<SuggestedUserHit[]> {
	if (!q.trim()) {
		return toSuggestedHits(await suggestPlayers(viewerId, limit, now));
	}
	const hits = await searchUsers(q, Math.max(limit, SEARCH_POOL));
	return toSuggestedHits(
		await rankMatches(
			viewerId,
			q,
			hits.map((h) => h.userId),
			limit,
			now
		)
	);
}

// The site search's Players section, ranked for the signed-in viewer: replaces
// core/search.ts's signed-out one (same key), which stays for visitors.
registerSearchProvider({
	key: "players",
	limit: 5,
	order: 20,
	search: async (q, limit, viewerId) =>
		viewerId
			? (await searchUsersFor(viewerId, q, limit)).map((u) =>
					toPlayerResult(u, q, signalNote(u))
				)
			: (await searchUsers(q, limit)).map((u) => toPlayerResult(u, q)),
	title: "Players",
});
