// Which items can be the prize of a hunt (#387): Iconic, not retired, and
// nobody has or ever had one. Staff choose one, or a queue of them (#2027).
import type { HuntItem } from "@hype/contracts/hunt";
import {
	HuntModel,
	InventoryItemModel,
	ItemHistoryModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";

import { badRequest, conflict } from "../../lib/errors";
import { huntItem, type Id, NOT_A_PRIZE } from "./hunts";

type Session = mongoose.ClientSession;

/** Prizes shown to choose from, newest first. */
const PRIZES_MAX = 200;
/** A hunt in one of these states keeps its prize for itself. */
const KEEPS_PRIZE = ["draft", "running", "won"] as const;

/** An item is sold for gems or given as a prize, never both (#233). */
const PRIZE_FILTER = {
	currencyPrice: { $not: { $gt: 0 } },
	quality: "Iconic",
	retiredAt: null,
	type: { $nin: [...NOT_A_PRIZE] },
};

/** Did anybody ever get a copy? The history has a row for every copy made. */
async function wasHandedOut(itemId: Id, session?: Session): Promise<boolean> {
	const inHistory = await ItemHistoryModel.findOne(
		{ itemId },
		{ _id: 1 },
		{ session }
	).lean();
	if (inHistory) {
		return true;
	}
	const inInventory = await InventoryItemModel.findOne(
		{ itemId },
		{ _id: 1 },
		{ session }
	).lean();
	return inInventory !== null;
}

/** Throws what is wrong with this prize for hunt `number`; 0 for one to come. */
export async function checkPrize(
	itemId: Id,
	number: number,
	session?: Session
): Promise<void> {
	const item = await StoreItemModel.findOne(
		{ _id: itemId, ...PRIZE_FILTER },
		{ _id: 1 },
		{ session }
	).lean();
	if (!item) {
		throw badRequest(
			"The prize must be an Iconic item from the item catalog that is not sold for gems."
		);
	}
	if (await wasHandedOut(itemId, session)) {
		throw conflict(
			"Somebody already has or had this item. Choose an Iconic item nobody has."
		);
	}
	const other = await HuntModel.findOne(
		{
			number: { $ne: number },
			prizeItemId: itemId,
			state: { $in: [...KEEPS_PRIZE] },
		},
		{ number: 1 },
		{ session }
	).lean<{ number: number }>();
	if (other) {
		throw conflict(`This item is already the prize of hunt ${other.number}.`);
	}
}

/** Iconic items nobody has or had, and no other hunt gives. */
export async function freePrizes(): Promise<HuntItem[]> {
	const taken = await HuntModel.distinct("prizeItemId", {
		prizeItemId: { $ne: null },
		state: { $in: ["running", "won"] },
	});
	const rows = await StoreItemModel.find(
		{ ...PRIZE_FILTER, _id: { $nin: taken } },
		{ image: 1, name: 1, quality: 1 }
	)
		.sort({ _id: -1 })
		.limit(PRIZES_MAX)
		.lean<{ _id: Id; image?: string; name: string; quality?: string }[]>();
	const used = await Promise.all(rows.map((row) => wasHandedOut(row._id)));
	return rows.filter((_, index) => !used[index]).map(huntItem);
}
