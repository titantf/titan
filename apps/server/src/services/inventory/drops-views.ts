// Read side of the drops feed (GET /api/items/drops and /summary). Public
// and viewer-independent, so it can be cached: players with a private
// profile or inventory are masked for everybody and banned players' rows are
// left out.
import type {
	DropRow,
	DropsPage,
	DropsQuery,
	DropsSummary,
} from "@hype/contracts/item-history";
import {
	DROP_HOWS,
	DROPS_BEST_LIMIT,
	DROPS_SERVERS_LIMIT,
	NOTABLE_MIN_QUALITY,
	qualityRankOf,
} from "@hype/contracts/item-history";
import { ITEM_QUALITIES } from "@hype/contracts/items";
import type { ItemDrop } from "@hype/db";
import { ItemDropModel, mongoose, ProfileModel, UserModel } from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { isObjectIdString } from "@hype/db/lib/text";

import { cached, clearCache } from "../stats/cache";
import { loadHistoryItems } from "./history-items";
import type { PrivacySettings } from "./history-players";
import {
	hidesItems,
	loadHistoryPlayers,
	PRIVACY_FIELDS,
} from "./history-players";
import { sortSpec } from "./sort";

type ObjectId = mongoose.Types.ObjectId;
type DropDoc = ItemDrop & { _id: ObjectId; createdAt: Date };

const CACHE_PREFIX = "items:drops:";
const BANNED_TTL_MS = 60_000;
export const DROPS_SUMMARY_TTL_MS = 20_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ALL_RANKS = ITEM_QUALITIES.map((_, rank) => rank);

/** Tests and writers that must show a change at once drop the cached reads. */
export const clearDropsCache = (): void => clearCache(CACHE_PREFIX);

/** Users whose ban is in force (their rows are left out). Cached for a minute. */
export function bannedUserIds(): Promise<ObjectId[]> {
	return cached(`${CACHE_PREFIX}banned`, BANNED_TTL_MS, async () => {
		const now = new Date();
		const users = await UserModel.find(
			{
				banned: true,
				$or: [{ banExpires: null }, { banExpires: { $gt: now } }],
			},
			{ _id: 1 }
		).lean<{ _id: ObjectId }[]>();
		return users.map((u) => u._id);
	});
}

async function toRows(docs: DropDoc[]): Promise<DropRow[]> {
	const [players, items] = await Promise.all([
		loadHistoryPlayers(
			docs.map((d) => d.userId),
			null
		),
		loadHistoryItems(docs.flatMap((d) => [d.itemId, d.sourceItemId])),
	]);
	return docs.flatMap((d) => {
		const item = items.get(String(d.itemId));
		const player = players.get(d.userId);
		if (!(item && player)) {
			return [];
		}
		const { description: _description, ...view } = item;
		const source = d.sourceItemId ? items.get(String(d.sourceItemId)) : null;
		return [
			{
				activity: d.activity ?? null,
				at: d.createdAt.toISOString(),
				how: d.how,
				id: String(d._id),
				item: view,
				player,
				quantity: d.quantity ?? 1,
				serial: typeof d.serial === "number" ? d.serial : null,
				server: d.serverId
					? {
							id: String(d.serverId),
							map: d.serverMap ?? "",
							name: d.serverName ?? "",
						}
					: null,
				source: source
					? {
							id: source.id,
							image: source.image,
							name: source.name,
							quality: source.quality,
							type: source.type,
						}
					: null,
			},
		];
	});
}

const EMPTY: DropsPage = { items: [], nextCursor: null };

/**
 * The river, newest first. Without `quality` only notable rows are listed
 * (NOTABLE_MIN_QUALITY and above, plus every unbox); with it, every row of
 * that quality or higher. Each filter is a list of point values, so the
 * { notable, how, qualityRank, _id } index answers any mix in _id order.
 */
export async function listDrops(
	query: DropsQuery,
	page: { cursor?: string; limit: number }
): Promise<DropsPage> {
	const filter: Record<string, unknown> = {
		how: query.how ?? { $in: [...DROP_HOWS] },
		notable: query.quality ? { $in: [true, false] } : true,
		qualityRank: {
			$in: query.quality
				? ALL_RANKS.filter((rank) => rank >= qualityRankOf(query.quality))
				: ALL_RANKS,
		},
	};
	if (query.server) {
		if (!isObjectIdString(query.server)) {
			return EMPTY;
		}
		filter.serverId = new mongoose.Types.ObjectId(query.server);
	}
	if (query.item) {
		if (!isObjectIdString(query.item)) {
			return EMPTY;
		}
		filter.itemId = new mongoose.Types.ObjectId(query.item);
	}
	const banned = await bannedUserIds();
	if (query.player) {
		// A private profile or inventory hides its owner's luck: no rows by
		// player (this read is cached and the same for everybody, owner too).
		const profile = await ProfileModel.findOne(
			{ steamId: query.player },
			{ ...PRIVACY_FIELDS, userId: 1 }
		).lean<{
			settings?: PrivacySettings;
			userId: ObjectId;
		}>();
		const hidden =
			!profile ||
			hidesItems(profile.settings) ||
			banned.some((id) => String(id) === String(profile.userId));
		if (hidden) {
			return EMPTY;
		}
		filter.userId = profile.userId;
	} else if (banned.length > 0) {
		filter.userId = { $nin: banned };
	}
	const docs = await ItemDropModel.find({
		...filter,
		...cursorFilter(page.cursor, "_id", -1),
	})
		.sort({ _id: -1 })
		.limit(page.limit + 1)
		.lean<DropDoc[]>();
	const paged = cursorPage(docs, page.limit, (d) => ({
		id: d._id,
		v: String(d._id),
	}));
	return { items: await toRows(paged.items), nextCursor: paged.nextCursor };
}

/** 00:00 UTC of the day `now` is in. */
export const utcDayStart = (now: Date): Date =>
	new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

/** The summary as of `now` (uncached; `dropsSummary` caches it). */
export async function computeDropsSummary(now: Date): Promise<DropsSummary> {
	const dayStart = utcDayStart(now);
	const since = new Date(now.getTime() - DAY_MS);
	const banned = await bannedUserIds();
	const visible = banned.length > 0 ? { userId: { $nin: banned } } : {};
	const [counts, best, servers] = await Promise.all([
		ItemDropModel.aggregate<{ _id: number; count: number }>([
			{ $match: { createdAt: { $gte: dayStart }, ...visible } },
			{ $group: { _id: "$qualityRank", count: { $sum: "$quantity" } } },
		]),
		ItemDropModel.find({
			createdAt: { $gte: since },
			notable: true,
			...visible,
		})
			.sort(sortSpec(["qualityRank", -1], ["_id", -1]))
			.limit(DROPS_BEST_LIMIT)
			.lean<DropDoc[]>(),
		ItemDropModel.aggregate<{
			_id: ObjectId;
			name: string;
			notable: number;
			total: number;
		}>([
			{
				$match: {
					createdAt: { $gte: since },
					serverId: { $exists: true },
					...visible,
				},
			},
			{
				$group: {
					_id: "$serverId",
					name: { $last: "$serverName" },
					notable: { $sum: { $cond: ["$notable", "$quantity", 0] } },
					total: { $sum: "$quantity" },
				},
			},
			{ $sort: sortSpec(["notable", -1], ["total", -1], ["_id", 1]) },
			{ $limit: DROPS_SERVERS_LIMIT },
		]),
	]);
	const byRank = new Map(counts.map((c) => [c._id, c.count]));
	return {
		best: await toRows(best),
		byQuality: [...ITEM_QUALITIES]
			.map((quality, rank) => ({ count: byRank.get(rank) ?? 0, quality }))
			.filter((q) => q.count > 0)
			.reverse(),
		day: dayStart.toISOString().slice(0, 10),
		notableMinQuality: NOTABLE_MIN_QUALITY,
		servers: servers.map((s) => ({
			id: String(s._id),
			name: s.name ?? "",
			notable: s.notable,
			total: s.total,
		})),
		today: counts.reduce((sum, c) => sum + c.count, 0),
	};
}

/** Today in UTC, the rarest of the last 24 hours, the luckiest servers. Cached for 20 s. */
export function dropsSummary(): Promise<DropsSummary> {
	return cached(`${CACHE_PREFIX}summary`, DROPS_SUMMARY_TTL_MS, () =>
		computeDropsSummary(new Date())
	);
}
