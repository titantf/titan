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
import type { Id, Session } from "./common";
import { MarketError, toObjectId } from "./common";

export interface TradableDef {
	function?: string | null;
	type?: string | null;
}

const FLAIR_FUNCTION_RE = /^flair:(?<name>.+)$/iu;
const FLAIR_TYPE_RE = /^flair$/iu;
/** Gift cards are credits and EXP packs are XP. */
const CURRENCY_LIKE_RE = /gift|exppack/iu;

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
