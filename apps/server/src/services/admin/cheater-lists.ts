// Which players of ours are on a public list of known cheaters (#2907), for
// staff. The lists (@hype/contracts/cheater-lists) are read from GitHub at
// most once a day and kept in memory: nothing about a player is stored, and
// nobody is banned or kept out over them. No join waits for this either: only
// the staff pages ask. A list that can't be read keeps its last copy, or
// counts as unknown, never as "not listed".
import {
	CHEATER_LISTS,
	type CheaterListId,
	type CheaterListSource,
	LISTED_LATELY_DAYS,
	LISTED_PLAYERS_SHOWN,
	type ListedPlayersResponse,
	type PlayerCheaterListsResponse,
} from "@hype/contracts/cheater-lists";
import { type mongoose, ProfileModel, UserModel } from "@hype/db";
import { tryToSteamId64 } from "@hype/db/lib/steamid";

import { logEvent } from "../../lib/request-log";
import { parseJson, readCapped } from "../tf2/steam/web-api";

const DAY_MS = 86_400_000;
/** How long a good read of the lists is used. */
export const LISTS_FRESH_MS = DAY_MS;
/** How soon a list that could not be read is asked for again. */
export const LISTS_RETRY_MS = 5 * 60_000;
const TIMEOUT_MS = 5000;
/** The lists are under 200 kB. */
const MAX_BYTES = 4 * 1024 * 1024;
/** What a list says about a player that counts here; the rest is about chat. */
const CHEATING = new Set<unknown>(["cheater", "exploiter"]);

type Ids = ReadonlySet<string>;

let fetchList: typeof fetch = fetch;
let nextReadAt = 0;
let reading: Promise<void> | null = null;
const loaded = new Map<CheaterListId, Ids>();

/** TEST ONLY: forget the lists and read them with `next` from now on. */
export function setCheaterListFetch(next: typeof fetch): void {
	fetchList = next;
	nextReadAt = 0;
	reading = null;
	loaded.clear();
}

/** The SteamIDs a list calls cheaters, or null when it is no such list. */
export function readCheaterIds(body: unknown): Ids | null {
	const players = (body as { players?: unknown } | null | undefined)?.players;
	if (!Array.isArray(players)) {
		return null;
	}
	const ids = new Set<string>();
	for (const row of players as ({
		attributes?: unknown;
		steamid?: unknown;
	} | null)[]) {
		const marks = Array.isArray(row?.attributes) ? row.attributes : [];
		const steamId =
			typeof row?.steamid === "string" ? tryToSteamId64(row.steamid) : null;
		if (steamId && marks.some((mark) => CHEATING.has(mark))) {
			ids.add(steamId);
		}
	}
	return ids.size > 0 ? ids : null;
}

/** Reads one list; false when that did not work, and the last copy stays. */
async function readList(list: CheaterListSource): Promise<boolean> {
	try {
		const response = await fetchList(list.fileUrl, {
			headers: { accept: "application/json" },
			redirect: "error",
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		const text = response.ok ? await readCapped(response, MAX_BYTES) : null;
		const ids = text === null ? null : readCheaterIds(parseJson(text));
		if (ids) {
			loaded.set(list.id, ids);
			return true;
		}
		logEvent("warn", {
			action: "cheater_lists.unreadable",
			list: list.id,
			status: response.status,
		});
	} catch (error) {
		logEvent("warn", { action: "cheater_lists.failed", list: list.id }, error);
	}
	return false;
}

async function readLists(now: number): Promise<void> {
	const read = await Promise.all(CHEATER_LISTS.map(readList));
	nextReadAt = now + (read.every(Boolean) ? LISTS_FRESH_MS : LISTS_RETRY_MS);
}

/** The ids of every list that could be read, asked for again when old. */
async function cheaterLists(
	now: number
): Promise<ReadonlyMap<CheaterListId, Ids>> {
	if (now >= nextReadAt) {
		reading ??= readLists(now).finally(() => {
			reading = null;
		});
		await reading;
	}
	return loaded;
}

const listsNaming = (
	lists: ReadonlyMap<CheaterListId, Ids>,
	steamId: string
): CheaterListId[] =>
	CHEATER_LISTS.flatMap(({ id }) => (lists.get(id)?.has(steamId) ? [id] : []));

/** What each list says about one player. */
export async function playerCheaterLists(
	steamId: string | null | undefined,
	now = Date.now()
): Promise<PlayerCheaterListsResponse> {
	const lists = await cheaterLists(now);
	return {
		lists: CHEATER_LISTS.map(({ id }) => ({
			id,
			listed: lists.get(id)?.has(steamId ?? "") ?? null,
		})),
	};
}

interface ProfileRow {
	avatar?: string;
	lastPlayedAt?: Date | null;
	name: string;
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

/** The ones of `userIds` who are banned at `now`. */
async function bannedAmong(
	userIds: mongoose.Types.ObjectId[],
	now: number
): Promise<Set<string>> {
	const rows = await UserModel.find(
		{ _id: { $in: userIds }, banned: true },
		{ banExpires: 1 }
	).lean<{ _id: unknown; banExpires?: Date | null }[]>();
	return new Set(
		rows
			.filter((row) => !row.banExpires || row.banExpires.getTime() > now)
			.map((row) => String(row._id))
	);
}

/** Every player of ours on a list: the counts, and who played last. */
export async function listListedPlayers(
	now = Date.now()
): Promise<ListedPlayersResponse> {
	const lists = await cheaterLists(now);
	const since = new Date(now - LISTED_LATELY_DAYS * DAY_MS);
	const steamIds = [...new Set([...lists.values()].flatMap((ids) => [...ids]))];
	const [profiles, playersLately] = await Promise.all([
		ProfileModel.find(
			{ steamId: { $in: steamIds } },
			{ avatar: 1, lastPlayedAt: 1, name: 1, steamId: 1, userId: 1 }
		).lean<ProfileRow[]>(),
		ProfileModel.countDocuments({ lastPlayedAt: { $gte: since } }),
	]);
	const banned = await bannedAmong(
		profiles.map((row) => row.userId),
		now
	);
	const rows = profiles
		.map((row) => ({
			banned: banned.has(String(row.userId)),
			lists: listsNaming(lists, row.steamId),
			playedAt: row.lastPlayedAt?.getTime() ?? 0,
			row,
		}))
		.sort((a, b) => b.playedAt - a.playedAt);
	const lately = rows.filter((r) => r.playedAt >= since.getTime());
	return {
		counts: {
			listed: rows.length,
			listedBanned: rows.filter((r) => r.banned).length,
			listedLately: lately.length,
			listedLatelyNotBanned: lately.filter((r) => !r.banned).length,
			listedLatelyOnAll: lately.filter(
				(r) => r.lists.length === CHEATER_LISTS.length
			).length,
			playersLately,
		},
		items: rows.slice(0, LISTED_PLAYERS_SHOWN).map((r) => ({
			avatar: r.row.avatar || null,
			banned: r.banned,
			id: String(r.row.userId),
			lastPlayedAt: r.row.lastPlayedAt?.toISOString() ?? null,
			lists: r.lists,
			name: r.row.name,
			steamId: r.row.steamId,
		})),
		lists: CHEATER_LISTS.map(({ id }) => ({
			entries: lists.get(id)?.size ?? null,
			id,
		})),
	};
}
