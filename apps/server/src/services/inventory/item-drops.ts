// Write side of the drops feed. Called by the item gateway in the same
// transaction when copies are created by luck or play (drop, unbox, craft,
// reward) and when copies are given (a shop gift, a gift parcel, a giveaway
// prize or a staff grant: `gift`, #1061). It records and shows; nothing
// moves because of it.
import {
	DROP_HOW_BY_ORIGIN,
	isNotableDrop,
	qualityRankOf,
} from "@hype/contracts/item-history";
import { ItemDropModel, mongoose, StoreItemModel } from "@hype/db";

import { logMemberDrops } from "../guilds/events";
import { shareRareDrops } from "../social/moment-events";
import type { ItemCause } from "./item-history";
import type { StoredItemOrigin } from "./item-origin";

type ObjectId = mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;
type Id = string | ObjectId;

export interface DropInput {
	itemId: Id;
	quantity: number;
	/** Serials of the copies; the row links to one only when it is one copy. */
	serials: readonly number[];
	steamId: string;
	userId: Id;
}

/** One given grant: the recipient, the copies and who gave them how. */
export interface GiftDropInput {
	itemId: Id;
	/** The copies' gift origin (#1053): the giver, the kind and the way. */
	origin: StoredItemOrigin;
	quantity: number;
	serials: readonly number[];
	steamId?: string | null;
	userId: Id;
}

const oid = (id: Id): ObjectId =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

/** The quality of each item definition ("Common" when unknown). */
export async function qualitiesOf(
	itemIds: readonly Id[],
	session?: ClientSession
): Promise<(itemId: Id) => string> {
	const ids = [...new Set(itemIds.map(String))];
	const defs = await StoreItemModel.find(
		{ _id: { $in: ids } },
		{ quality: 1 },
		{ session }
	).lean<{ _id: ObjectId; quality?: string }[]>();
	const qualityOf = new Map(
		defs.map((d) => [String(d._id), d.quality ?? "Common"])
	);
	return (itemId) => qualityOf.get(String(itemId)) ?? "Common";
}

/** The serial a feed row links to: only a row of exactly one copy has one. */
const serialOf = (drop: { quantity: number; serials: readonly number[] }) =>
	drop.quantity === 1 && drop.serials[0] ? { serial: drop.serials[0] } : {};

/**
 * One feed row per grant (player, item, quantity) when the cause is a drop,
 * an unbox, a craft or a reward. Purchases, trades, market sales and refunds
 * write nothing; gifts and staff grants are written by `recordGiftDrops`.
 * A rare find also gets a line in the finder's guild log and a feed post.
 */
export async function recordDrops(
	drops: readonly DropInput[],
	cause: ItemCause,
	session: ClientSession
): Promise<number> {
	const how = DROP_HOW_BY_ORIGIN[cause.origin];
	if (!how || cause.feed === false || drops.length === 0) {
		return 0;
	}
	const qualityOf = await qualitiesOf(
		drops.map((d) => d.itemId),
		session
	);
	const quality = (drop: DropInput) => qualityOf(drop.itemId);
	await ItemDropModel.insertMany(
		drops.map((drop) => ({
			...(cause.activity ? { activity: cause.activity } : {}),
			how,
			itemId: oid(drop.itemId),
			notable: isNotableDrop(how, quality(drop)),
			quality: quality(drop),
			qualityRank: qualityRankOf(quality(drop)),
			quantity: drop.quantity,
			...serialOf(drop),
			...(cause.server
				? {
						serverId: oid(cause.server.id),
						serverMap: cause.server.map,
						serverName: cause.server.name,
					}
				: {}),
			...(cause.sourceItemId ? { sourceItemId: oid(cause.sourceItemId) } : {}),
			steamId: drop.steamId,
			userId: oid(drop.userId),
		})),
		{ session }
	);
	const finds = drops.map((drop) => ({ ...drop, quality: quality(drop) }));
	await logMemberDrops(how, finds, session);
	await shareRareDrops(how, finds, { session });
	return drops.length;
}

/**
 * One `gift` feed row per given grant: a shop gift, a Secret Santa or
 * birthday parcel, a giveaway prize or a staff grant (#1061). The row keeps
 * the copy's origin (who gave it and how) for the gift label and badge.
 * Every gift is notable, whatever its quality. Gifts get no guild log line.
 */
export async function recordGiftDrops(
	gifts: readonly GiftDropInput[],
	session: ClientSession
): Promise<number> {
	const given = gifts.filter((g) => g.quantity > 0);
	if (given.length === 0) {
		return 0;
	}
	const qualityOf = await qualitiesOf(
		given.map((g) => g.itemId),
		session
	);
	await ItemDropModel.insertMany(
		given.map((g) => {
			const quality = qualityOf(g.itemId);
			return {
				gift: g.origin,
				how: "gift" as const,
				itemId: oid(g.itemId),
				notable: isNotableDrop("gift", quality),
				quality,
				qualityRank: qualityRankOf(quality),
				quantity: g.quantity,
				...serialOf(g),
				...(g.steamId ? { steamId: g.steamId } : {}),
				userId: oid(g.userId),
			};
		}),
		{ session }
	);
	return given.length;
}
