// Write side of the drops feed. Called by the item gateway when copies are
// created by luck or play (drop, unbox, craft, reward), in the same
// transaction. It records and shows; nothing moves because of it.
import {
	DROP_HOW_BY_ORIGIN,
	isNotableDrop,
	qualityRankOf,
} from "@hype/contracts/item-history";
import { ItemDropModel, mongoose, StoreItemModel } from "@hype/db";

import type { ItemCause } from "./item-history";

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

const oid = (id: Id): ObjectId =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

/**
 * One feed row per grant (player, item, quantity) when the cause is a drop,
 * an unbox, a craft or a reward. Purchases, gifts, trades, market sales,
 * refunds and staff grants write nothing.
 */
export async function recordDrops(
	drops: readonly DropInput[],
	cause: ItemCause,
	session: ClientSession
): Promise<number> {
	const how = DROP_HOW_BY_ORIGIN[cause.origin];
	if (!how || drops.length === 0) {
		return 0;
	}
	const itemIds = [...new Set(drops.map((d) => String(d.itemId)))];
	const defs = await StoreItemModel.find(
		{ _id: { $in: itemIds } },
		{ quality: 1 },
		{ session }
	).lean<{ _id: ObjectId; quality?: string }[]>();
	const qualityOf = new Map(
		defs.map((d) => [String(d._id), d.quality ?? "Common"])
	);
	await ItemDropModel.insertMany(
		drops.map((drop) => {
			const quality = qualityOf.get(String(drop.itemId)) ?? "Common";
			return {
				...(cause.activity ? { activity: cause.activity } : {}),
				how,
				itemId: oid(drop.itemId),
				notable: isNotableDrop(how, quality),
				quality,
				qualityRank: qualityRankOf(quality),
				quantity: drop.quantity,
				...(drop.quantity === 1 && drop.serials[0]
					? { serial: drop.serials[0] }
					: {}),
				...(cause.server
					? {
							serverId: oid(cause.server.id),
							serverMap: cause.server.map,
							serverName: cause.server.name,
						}
					: {}),
				...(cause.sourceItemId
					? { sourceItemId: oid(cause.sourceItemId) }
					: {}),
				steamId: drop.steamId,
				userId: oid(drop.userId),
			};
		}),
		{ session }
	);
	return drops.length;
}
