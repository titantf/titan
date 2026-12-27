// Read side of the drops feed (GET /api/items/drops and /summary). Public
// and viewer-independent, so it can be cached: players with a private
// profile or inventory are masked for everybody and banned players' rows are
// left out. A gift row (#1061) is left out entirely while its recipient or
// its named giver is private, so a private player's giving never shows.
import {
	DROP_HOWS,
	DROPS_BEST_LIMIT,
	DROPS_SERVERS_LIMIT,
	type DropRow,
	type DropsPage,
	type DropsQuery,
	type DropsSummary,
	FOUND_HOWS,
	NOTABLE_MIN_QUALITY,
	qualityRankOf,
} from "@hype/contracts/item-history";
import { type ItemSource, readSource } from "@hype/contracts/item-source";
import { ITEM_QUALITIES } from "@hype/contracts/items";
import {
	type ItemDrop,
	ItemDropModel,
	mongoose,
	ProfileModel,
	UserModel,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { isObjectIdString } from "@hype/db/lib/text";

import {
	type ChatServerNames,
	chatServerNames,
	savedServerName,
} from "../chat/server-names";
import { cached, clearCache } from "../stats/cache";
import { historyCopy, loadHistoryItems } from "./history-items";
import {
	hidesItems,
	loadHistoryPlayers,
	PRIVACY_FIELDS,
	type PrivacySettings,
} from "./history-players";
import { serialCopies } from "./item-copies";
import { giftViews, type OriginRead } from "./item-gifts";
import { hidesItem } from "./present-view";
import { shinyMark } from "./shiny";
import { sortSpec } from "./sort";

type ObjectId = mongoose.Types.ObjectId;
type DropDoc = Omit<ItemDrop, "gift"> & {
	_id: ObjectId;
	createdAt: Date;
	gift?: OriginRead | null;
};

const CACHE_PREFIX = "items:drops:";
const BANNED_TTL_MS = 60_000;
export const DROPS_SUMMARY_TTL_MS = 20_000;
/**
 * The website stands in as this server for a chest opened on it
 * (services/game/core/site-ctx.ts): it is no game server (#2873).
 */
const SITE_SERVER_ID = new mongoose.Types.ObjectId("0".repeat(24));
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

/** The giver a gift row names: none for a staff grant (staff stay unnamed). */
const giverOf = (d: DropDoc) =>
	d.gift && d.gift.kind !== "staff-grant" ? d.gift.giverId : null;

/** The server a drop happened on; null for one on the website. */
const serverOf = (d: DropDoc, names: ChatServerNames): DropRow["server"] =>
	d.serverId
		? {
				id: String(d.serverId),
				map: d.serverMap ?? "",
				name: savedServerName(names, d.serverName),
			}
		: null;

/**
 * What the player did for it. The row names its server itself, and a private
 * player's row or a wrapped present says no more than the kind.
 */
function earnedOf(d: DropDoc, short: boolean): ItemSource | null {
	const source = readSource(d.earned);
	if (!source) {
		return null;
	}
	const { server: _server, ...told } = source;
	return short ? { kind: told.kind } : told;
}

async function toRows(all: DropDoc[]): Promise<DropRow[]> {
	// A private gift writes no row; one marked private is still left out (#1061).
	const docs = all.filter((d) => !d.offFeed);
	const [players, items, gifts, copies, names] = await Promise.all([
		loadHistoryPlayers(
			docs.flatMap((d) => [d.userId, giverOf(d)]),
			null
		),
		loadHistoryItems(docs.flatMap((d) => [d.itemId, d.sourceItemId])),
		giftViews(
			docs.map((d) => d.gift ?? null),
			null
		),
		serialCopies(
			docs.flatMap((d) => d.serial ?? []),
			null
		),
		chatServerNames(),
	]);
	// A private player's row shows the item, nothing else of the copy.
	const copyOf = (d: DropDoc) => {
		const copy = copies.get(d.serial ?? 0) ?? null;
		return hidesItem(copy?.wrap) || !players.isPrivate(d.userId) ? copy : null;
	};
	return docs.flatMap((d, i) => {
		const item = items.get(String(d.itemId));
		const player = players.get(d.userId);
		if (!(item && player)) {
			return [];
		}
		if (
			d.gift &&
			(players.isPrivate(d.userId) || players.isPrivate(giverOf(d)))
		) {
			return [];
		}
		const { description: _description, ...view } = item;
		const copy = copyOf(d);
		const source = d.sourceItemId ? items.get(String(d.sourceItemId)) : null;
		return [
			{
				activity: d.activity ?? null,
				at: createdIsoOf(d),
				earned: earnedOf(
					d,
					players.isPrivate(d.userId) || hidesItem(copy?.wrap)
				),
				gift: gifts[i] ?? null,
				how: d.how,
				id: String(d._id),
				item: {
					...historyCopy(view, copy),
					// Several Shiny copies in one row have no serial to read it from.
					...shinyMark(
						d.shiny && !(hidesItem(copy?.wrap) || players.isPrivate(d.userId))
					),
				},
				player,
				quantity: d.quantity ?? 1,
				// The serial's page would tell what was in the present.
				serial: hidesItem(copy?.wrap) ? null : (d.serial ?? null),
				server: serverOf(d, names),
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
 * (NOTABLE_MIN_QUALITY and above, plus every unbox and every gift); with it,
 * every row of that quality or higher. Each filter is a list of point
 * values, so the { notable, how, qualityRank, _id } index answers any mix in
 * _id order.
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
	// Counts and the rarest are of items found by luck or play: no gifts.
	const found = { $in: [...FOUND_HOWS] };
	const [counts, best, servers, names] = await Promise.all([
		ItemDropModel.aggregate<{ _id: number; count: number }>([
			{ $match: { createdAt: { $gte: dayStart }, how: found, ...visible } },
			{ $group: { _id: "$qualityRank", count: { $sum: "$quantity" } } },
		]),
		ItemDropModel.find({
			createdAt: { $gte: since },
			how: found,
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
					serverId: { $gt: SITE_SERVER_ID },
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
		chatServerNames(),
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
			name: savedServerName(names, s.name),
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
