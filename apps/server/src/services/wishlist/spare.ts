// What the viewer can give away for somebody's wishlist (#4987): the spare
// copies that may leave now, and whether that player takes them. "Give yours"
// opens a trade offer, so the rules of the trade offers decide.
import type { WishMine } from "@hype/contracts/wishlist";
import { InventoryItemModel, type mongoose, StoreItemModel } from "@hype/db";

import { PLAIN_COPY } from "../inventory/upgrade-rules";
import { wornCopyIds } from "../inventory/worn-now";
import { offerableCopies } from "../item-rewards/own";
import { isOfferedTo, offerChoice } from "../market/offer-rules";
import { moveRefusal, type TradableDef } from "../market/tradable";
import { checkPartner } from "../market/trade-partner";
import { oid } from "./list";
import { type OfferSettings, takesWishGifts, wishGiftsOpen } from "./offers";

type ObjectId = mongoose.Types.ObjectId;

/** No paint, name, effect, kill count or anything else of its own. */
const { quantity: _quantity, ...NOTHING_OF_ITS_OWN } = PLAIN_COPY;

/** The spare copies of one item: not worn, not a favourite, not on hold. */
export interface Spare {
	copies: number;
	/** A plain copy when there is one, else the newest. */
	copyId: string;
	/** It may be given for nothing: a plain copy only (#5112). */
	gift: boolean;
	/** It may be swapped. */
	trade: boolean;
}

/** Which offers a player takes from the viewer. */
export interface Takes {
	/** Offers that ask for nothing. */
	gifts: boolean;
	trades: boolean;
}

/** The viewer's spare copies of the items of `ids`, by item id. */
export async function spareOf(
	viewerId: string,
	ids: readonly ObjectId[]
): Promise<Map<string, Spare>> {
	const userId = oid(viewerId);
	const worn = await wornCopyIds(userId, ids);
	const spares = {
		...offerableCopies(userId, worn),
		heldUntil: { $not: { $gt: new Date() } },
		itemId: { $in: [...ids] },
	};
	const newestOf = (match: Record<string, unknown>) =>
		InventoryItemModel.aggregate<{ _id: ObjectId; copy: ObjectId; n: number }>([
			{ $match: match },
			{ $group: { _id: "$itemId", copy: { $max: "$_id" }, n: { $sum: 1 } } },
		]);
	const [rows, plainRows] = await Promise.all([
		newestOf(spares),
		newestOf({ $and: [spares, NOTHING_OF_ITS_OWN] }),
	]);
	if (rows.length === 0) {
		return new Map();
	}
	const defs = await StoreItemModel.find(
		{ _id: { $in: rows.map((row) => row._id) } },
		{ function: 1, isGiftable: 1, isTradable: 1, type: 1 }
	).lean<(TradableDef & { _id: ObjectId })[]>();
	const byId = new Map(defs.map((def) => [String(def._id), def]));
	const plainOf = new Map(plainRows.map((row) => [String(row._id), row.copy]));
	return new Map(
		rows.flatMap((row) => {
			const def = byId.get(String(row._id));
			const plain = plainOf.get(String(row._id));
			return def
				? [
						[
							String(row._id),
							{
								copies: row.n,
								copyId: String(plain ?? row.copy),
								gift: Boolean(plain) && moveRefusal(def, "gift") === null,
								trade: moveRefusal(def, "trade") === null,
							},
						] as const,
					]
				: [];
		})
	);
}

/** Which offers `ownerId` takes from the viewer, as the offer itself checks. */
export async function takesFrom(
	ownerId: ObjectId,
	viewerId: string
): Promise<Takes> {
	const check = await checkPartner(String(ownerId), "", viewerId);
	const trades = check?.status === "ok";
	return {
		gifts:
			trades ||
			check?.profile.settings?.openGifts === true ||
			(await takesWishGifts(ownerId, viewerId)),
		trades,
	};
}

/** `takesFrom` for a friend, from settings that are read already. */
export function friendTakes(settings: OfferSettings | null | undefined): Takes {
	const trades =
		!settings?.privateInventory &&
		isOfferedTo(offerChoice(settings?.tradeOffersTitan), "friend");
	return {
		gifts: trades || settings?.openGifts === true || wishGiftsOpen(settings),
		trades,
	};
}

/** The viewer's side of one wish, or null when they have nothing to give. */
export function mineFor(
	spare: Spare | undefined,
	takes: Takes
): WishMine | null {
	const canGive = Boolean(spare?.gift && takes.gifts);
	const canTrade = Boolean(spare?.trade && takes.trades);
	return spare && (canGive || canTrade)
		? { canGive, canTrade, copyId: spare.copyId, spare: spare.copies }
		: null;
}
