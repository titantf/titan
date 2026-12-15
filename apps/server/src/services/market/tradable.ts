// What may go through the Marketplace at all. Every path that lists an item,
// asks for one, swaps one or sells one into a buy order asks this file first,
// at the moment it acts (not only when the listing was made).
//
// Flair (profile cosmetics, @hype/contracts/flair-catalog) is earned by play
// or given in a season. It must never turn into credits (Security condition
// of 30 Nov 2026): it could be farmed with idle time or a second account.
// On this branch Flair lives in `flair_unlocks`, not in the inventory, so no
// Flair item can reach a listing today. The gate below still refuses any
// catalogue item marked as Flair, so the rule holds the day Flair gets an
// inventory item. When `flairTradeable(item)` lands in the flair catalogue
// (branch flair-sources), `isFlairLocked` is the one place to call it.
import { StoreItemModel } from "@hype/db";

import { type Id, MarketError, type Session, toObjectId } from "./common";

export interface TradableDef {
	function?: string | null;
	type?: string | null;
}

const FLAIR_FUNCTION_RE = /^flair:(.+)$/i;
const FLAIR_TYPE_RE = /^flair$/i;
/** Gift cards are credits and EXP packs are XP. */
const CURRENCY_LIKE_RE = /gift|exppack/i;

/** The Flair catalogue id a store item stands for, if it is Flair. */
export function flairIdOf(def: TradableDef): string | null {
	const match = FLAIR_FUNCTION_RE.exec(def.function ?? "");
	if (match?.[1]) {
		return match[1];
	}
	return FLAIR_TYPE_RE.test(def.type ?? "") ? "" : null;
}

/**
 * True for Flair that may not be traded. Today that is all of it: every
 * Flair item on this branch is earned (hours of play) or a season reward.
 */
export function isFlairLocked(def: TradableDef): boolean {
	// Nothing in the catalogue is a shop item yet, so no id is looked up.
	return flairIdOf(def) !== null;
}

export const isCurrencyLike = (def: TradableDef): boolean =>
	CURRENCY_LIKE_RE.test(def.function ?? "");

/**
 * Items that stand in for currency and are never a gift (Secret Santa,
 * birthday gifts): gift cards (`Item_Gift<N>`, credits), Titan+ passes
 * (`Item_GiftPlus`), EXP packs (`Item_EXPPack<N>`, XP) and refund tickets
 * (`Item_Refund`, credits). Matched on StoreItem.function.
 */
export const GIFT_BLOCKED_FUNCTION_RE = /gift|exppack|refund/i;

/**
 * Why a catalogue item can never go into a gift, or null when it can. The
 * gift rules are the trade rules plus the currency stand-ins: Flair
 * (`assertMarketable`), currency-like items (`isCurrencyLike`) and
 * GIFT_BLOCKED_FUNCTION_RE.
 */
export function giftBlockReason(def: TradableDef): string | null {
	if (isFlairLocked(def)) {
		return "Flair you earned or got in a season cannot be given.";
	}
	if (
		isCurrencyLike(def) ||
		GIFT_BLOCKED_FUNCTION_RE.test(def.function ?? "")
	) {
		return "Gift cards, Titan+ passes, EXP packs and refund tickets cannot be given.";
	}
	return null;
}

/** A copy's own state that keeps it out of any swap or gift. */
export interface CopyState {
	favourite?: boolean | null;
	loadoutSlot?: number | null;
}

/** Not favourited and not equipped: the copies a swap or a gift may take. */
export const isPlainCopy = (copy: CopyState): boolean =>
	!copy.favourite &&
	(copy.loadoutSlot === null || copy.loadoutSlot === undefined);

/** `isPlainCopy` as a query condition, for the guarded move itself. */
export const PLAIN_COPY_FILTER = {
	favourite: { $ne: true },
	loadoutSlot: null,
} as const;

/** Why a copy cannot leave its owner's inventory as a gift, or null. */
export function copyBlockReason(copy: CopyState): string | null {
	if (copy.favourite) {
		return "Favourited items cannot be given. Unfavourite it first.";
	}
	return isPlainCopy(copy)
		? null
		: "Equipped items cannot be given. Unequip it first.";
}

/** Refuse Flair on any Marketplace path (listing, swap, buy order, sell). */
export function assertMarketable(def: TradableDef): void {
	if (isFlairLocked(def)) {
		throw new MarketError(
			409,
			"NOT_TRADABLE",
			"Flair you earned or got in a season cannot be listed, traded or sold."
		);
	}
}

/** `assertMarketable` for a catalogue id, read inside the caller's transaction. */
export async function assertItemMarketable(
	itemId: Id,
	session: Session
): Promise<void> {
	const def = await StoreItemModel.findById(
		toObjectId(itemId),
		{ function: 1, type: 1 },
		{ session }
	).lean<TradableDef>();
	if (!def) {
		throw new MarketError(404, "NOT_FOUND", "Unknown item.");
	}
	assertMarketable(def);
}

/** A listing may ask for any tradable item except currency-like ones. */
export function assertWantable(def: TradableDef): void {
	assertMarketable(def);
	if (isCurrencyLike(def)) {
		throw new MarketError(
			400,
			"WANT_NOT_TRADABLE",
			"Gift cards and EXP packs cannot be asked for. Ask for credits on top instead."
		);
	}
}
