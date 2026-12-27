// What may go through the Marketplace at all. Every path that lists an item,
// asks for one, swaps one or sells one into a buy order asks this file first,
// at the moment it acts (not only when the listing was made).
//
// The item's own switches (`isGiftable`, `isMarketable`, `isTradable`, set by
// staff) are read here and nowhere else (#530). A switch that was never set
// means allowed; only `false` refuses. The item gateway asks `assertMayLeave`
// before a copy leaves its owner, so no path, old or new, goes around them.
// Taking a copy back (a removed listing, an ended game, a returned gift) is
// never checked: nothing gets stuck when a switch is turned off.
//
// Flair (profile cosmetics, @hype/contracts/flair-catalog) is earned by play
// or given in a season. It must never turn into credits (Security condition
// of 30 Nov 2026): it could be farmed with idle time or a second account.
// Looks sold for credits are ordinary items (#933); a season item is in the
// inventory too (#1506) and is refused here, as `flairTradeable` says.
import { findFlairItem, flairTradeable } from "@hype/contracts/flair-catalog";
import { isPetType } from "@hype/contracts/pets";
import { siteItemOfFunction } from "@hype/contracts/site-items";
import { StoreItemModel } from "@hype/db";

import { brokenMessage, isBroken } from "../inventory/broken";
import { assertNoMedals, trophyLockedMessage } from "../medals/locked";
import { cached } from "../stats/cache";
import {
	type Id,
	MarketError,
	type ObjectId,
	type Session,
	toObjectId,
} from "./common";

/** The staff switches of a store item; missing means allowed. */
export interface MoveFlags {
	isGiftable?: boolean | null;
	isMarketable?: boolean | null;
	isTradable?: boolean | null;
}

export interface TradableDef extends MoveFlags {
	function?: string | null;
	type?: string | null;
}

/**
 * How a copy leaves its owner: `market` for credits on the Marketplace
 * (listing, buy order, auction, mystery box), `gift` for nothing back (gift offer,
 * birthday gift, Secret Santa), `trade` for every other swap and for stakes
 * (games, giveaways and the lottery share one item picker).
 */
export type ItemMove = "gift" | "market" | "trade";

/**
 * What the floor is asked: a move, or `santa` for a Secret Santa gift. That is
 * a gift too, but what the Gift Shop sells may go into it (#1350).
 */
export type LeaveMove = ItemMove | "santa";

const MOVE_FLAG = {
	gift: "isGiftable",
	market: "isMarketable",
	trade: "isTradable",
} as const satisfies Record<ItemMove, keyof MoveFlags>;

/** Query condition: the switch of the move is off. */
const SWITCHED_OFF = {
	gift: { isGiftable: false },
	market: { isMarketable: false },
	trade: { isTradable: false },
} as const satisfies Record<ItemMove, MoveFlags>;

const MOVE_REFUSED: Record<ItemMove, string> = {
	gift: "cannot be given.",
	market: "cannot be sold on the Marketplace.",
	trade: "cannot be traded.",
};

const FLAIR_FUNCTION_RE = /^flair:(.+)$/i;
const FLAIR_TYPE_RE = /^flair$/i;
/** Gift cards are credits and EXP packs are XP; the Giftapult (#276) is a consumable. */
const CURRENCY_LIKE_RE = /gift(?!apult|ing_man)|exppack/i;

/** The Flair catalogue id a store item stands for, if it is Flair. */
export function flairIdOf(def: TradableDef): string | null {
	const match = FLAIR_FUNCTION_RE.exec(def.function ?? "");
	if (match?.[1]) {
		return match[1];
	}
	return FLAIR_TYPE_RE.test(def.type ?? "") ? "" : null;
}

/**
 * True for Flair that may not be traded: anything marked as Flair itself,
 * and a site item whose look is earned instead of sold.
 */
export function isFlairLocked(def: TradableDef): boolean {
	if (flairIdOf(def) !== null) {
		return true;
	}
	const look = siteItemOfFunction(def.function);
	const item = look?.source === "flair" ? findFlairItem(look.id) : undefined;
	return item !== undefined && !flairTradeable(item);
}

/** Why the item's own switch refuses `move`, or null (missing = allowed). */
export const flagBlockReason = (
	def: MoveFlags,
	move: ItemMove
): string | null =>
	def[MOVE_FLAG[move]] === false ? `This item ${MOVE_REFUSED[move]}` : null;

/** Why no copy of an item may make `move`, or null: medals, bounty heads, Flair, switches. */
export function moveBlockReason(
	def: TradableDef,
	move: ItemMove
): string | null {
	const locked = trophyLockedMessage(def.type, def.function);
	if (locked) {
		return locked;
	}
	if (isFlairLocked(def)) {
		return move === "gift"
			? "Flair you earned or got in a season cannot be given."
			: "Flair you earned or got in a season cannot be listed, traded or sold.";
	}
	return flagBlockReason(def, move);
}

/** The move of a hand-over: a gift carries its origin, a sale pays credits. */
export function handOverMove(how: {
	event: "sold" | "traded";
	origin?: unknown;
}): ItemMove {
	if (how.origin) {
		return "gift";
	}
	return how.event === "sold" ? "market" : "trade";
}

/** The move of a hold: an auction and a mystery box sell for credits, the rest are stakes. */
export const holdMove = (refType: string): ItemMove =>
	refType === "Auction" || refType === "Mysterybox" ? "market" : "trade";

/**
 * The floor under every path: throw when a copy of one of the store items
 * `itemIds` may not leave its owner by `move`. The item gateway calls it in
 * the transaction that moves the copies. The message names no item, so a
 * wrapped present does not tell what is inside.
 */
export async function assertMayLeave(
	itemIds: readonly Id[],
	move: LeaveMove,
	session?: Session
): Promise<void> {
	if (itemIds.length === 0) {
		return;
	}
	await assertNoMedals(itemIds, session);
	const defs = await StoreItemModel.find(
		{ _id: { $in: itemIds.map(toObjectId) } },
		{ function: 1, isGiftable: 1, isMarketable: 1, isTradable: 1, type: 1 }
	)
		.session(session ?? null)
		.lean<TradableDef[]>();
	const reasonOf = (def: TradableDef) =>
		move === "santa" ? moveBlockReason(def, "gift") : moveRefusal(def, move);
	if (defs.some((def) => reasonOf(def) !== null)) {
		const what = itemIds.length > 1 ? "One of these items" : "This item";
		const refused = MOVE_REFUSED[move === "santa" ? "gift" : move];
		throw new MarketError(409, "NOT_TRADABLE", `${what} ${refused}`);
	}
}

/**
 * Ids of the store items whose switch refuses `move`, cached a minute: the
 * stake pickers leave them out. `assertMayLeave` refuses them at any time.
 */
export const refusedItemIds = (move: ItemMove): Promise<ObjectId[]> =>
	cached(`market:refused-ids:${move}`, 60_000, async () => {
		const rows = await StoreItemModel.find(SWITCHED_OFF[move], {
			_id: 1,
		}).lean<{ _id: ObjectId }[]>();
		return rows.map((row) => row._id);
	});

export const isCurrencyLike = (def: TradableDef): boolean =>
	CURRENCY_LIKE_RE.test(def.function ?? "");

/**
 * Items that stand in for currency and are never a gift (Secret Santa,
 * birthday gifts): gift cards (`Item_Gift<N>`, credits), Titan+ passes
 * (`Item_GiftPlus`), EXP packs (`Item_EXPPack<N>`, XP) and refund tickets
 * (`Item_Refund`, credits). Matched on StoreItem.function.
 */
export const GIFT_BLOCKED_FUNCTION_RE = /gift(?!apult|ing_man)|exppack|refund/i;

/**
 * Why a catalogue item can never go into a gift, or null when it can. The
 * gift rules are the move rules (`moveBlockReason`) plus the currency
 * stand-ins: currency-like items (`isCurrencyLike`) and
 * GIFT_BLOCKED_FUNCTION_RE.
 */
export function giftBlockReason(def: TradableDef): string | null {
	const reason = moveBlockReason(def, "gift");
	if (reason) {
		return reason;
	}
	if (
		isCurrencyLike(def) ||
		GIFT_BLOCKED_FUNCTION_RE.test(def.function ?? "")
	) {
		return "Gift cards, Titan+ passes, EXP packs and refund tickets cannot be given.";
	}
	return null;
}

/**
 * Why no copy of an item may make `move`, or null, with the gift rules for a
 * gift: the one answer of the pickers, the trade window and the floor (#2019).
 */
export function moveRefusal(def: TradableDef, move: ItemMove): string | null {
	return move === "gift" ? giftBlockReason(def) : moveBlockReason(def, move);
}

/** A copy's own state that keeps it out of any swap or gift. */
export interface CopyState {
	favourite?: boolean | null;
	/** Read it wherever a kept weapon can be offered: a broken one stays. */
	weapon?: object | null;
}

/**
 * Not favourited and not equipped: the copies a swap or a gift may take.
 * `worn`: it is in a loadout now, by ../inventory/worn-now.ts (#1899). The
 * slot a copy remembers for its next equip does not count.
 */
export const isPlainCopy = (copy: CopyState, worn: boolean): boolean =>
	!(copy.favourite || worn);

/**
 * The favourite half of `isPlainCopy` as a query condition, for the guarded
 * move itself. The equipped half needs none: an equip writes the copy, so it
 * conflicts with a move in a transaction that read the loadout.
 */
export const NOT_FAVOURITE = { favourite: { $ne: true } } as const;

/** Why a copy cannot leave its owner's inventory as a gift, or null. */
export function copyBlockReason(copy: CopyState, worn: boolean): string | null {
	if (isBroken(copy)) {
		return brokenMessage("given");
	}
	if (copy.favourite) {
		return "Favourited items cannot be given. Unfavourite it first.";
	}
	return isPlainCopy(copy, worn)
		? null
		: "Equipped items cannot be given. Unequip it first.";
}

/**
 * Why the Marketplace never sells a catalogue item for credits (no listing,
 * buy order or sale), or null when it does.
 */
export const marketBlockReason = (def: TradableDef): string | null =>
	moveBlockReason(def, "market");

/** Refuse what `moveBlockReason` names on any Marketplace path (listing, swap, buy order, sell). */
export function assertMarketable(
	def: TradableDef,
	move: ItemMove = "market"
): void {
	const reason = moveBlockReason(def, move);
	if (reason) {
		throw new MarketError(409, "NOT_TRADABLE", reason);
	}
}

/** `assertMarketable` for a catalogue id, read inside the caller's transaction. */
export async function assertItemMarketable(
	itemId: Id,
	session: Session
): Promise<void> {
	const def = await StoreItemModel.findById(
		toObjectId(itemId),
		{ function: 1, isMarketable: 1, type: 1 },
		{ session }
	).lean<TradableDef>();
	if (!def) {
		throw new MarketError(404, "NOT_FOUND", "Unknown item.");
	}
	assertMarketable(def);
}

/**
 * Why nobody can ask for an item by name (a buy order, a wanted item, a reward
 * of plain copies), or null. No two pets are the same (#1608): any pet of the
 * item would do, so the asker would get the worst one.
 */
export const askBlockReason = (def: TradableDef): string | null =>
	isPetType(def.type)
		? "No two pets are the same, so a pet can't be asked for or offered by its name alone."
		: null;

/** Refuse what `askBlockReason` names. */
export function assertAskable(def: TradableDef): void {
	const reason = askBlockReason(def);
	if (reason) {
		throw new MarketError(409, "NOT_TRADABLE", reason);
	}
}

/** A listing may ask for any tradable item except currency-like ones and pets. */
export function assertWantable(def: TradableDef): void {
	assertMarketable(def, "trade");
	assertAskable(def);
	if (isCurrencyLike(def)) {
		throw new MarketError(
			400,
			"WANT_NOT_TRADABLE",
			"Gift cards and EXP packs cannot be asked for. Ask for credits on top instead."
		);
	}
}
