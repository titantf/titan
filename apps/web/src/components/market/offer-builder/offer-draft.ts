import { plainText } from "@hype/contracts/colour-codes";
import {
	CREDITS_FOR_GEMS_MESSAGE,
	tradesCreditsForGems,
} from "@hype/contracts/market-limits";
// Pure model of a trade offer being built (unit-tested in offer-draft.test.ts).
import type { InventoryEntry, SendOfferBody } from "../types";

export type Side = "mine" | "theirs";

/** One side of the offer as typed: inventory item ids, credits ($) and gems. */
export interface SideDraft {
	credits: string;
	gems: string;
	items: string[];
}

export type OfferDraft = Record<Side, SideDraft>;

export const EMPTY_DRAFT: OfferDraft = {
	mine: { credits: "", gems: "", items: [] },
	theirs: { credits: "", gems: "", items: [] },
};

/** A typed credits or gems amount that adds something to the offer. */
export const hasAmount = (value: string) => Number(value) > 0;

/** Neither side offers an item, credits or gems. */
export const isOfferEmpty = (draft: OfferDraft) =>
	(["mine", "theirs"] as const).every(
		(side) =>
			draft[side].items.length === 0 &&
			!hasAmount(draft[side].credits) &&
			!hasAmount(draft[side].gems)
	);

const otherSide = (side: Side): Side => (side === "mine" ? "theirs" : "mine");

/**
 * Credits never buy gems: the amounts `side` may not add because the other
 * side already has the opposite currency.
 */
export const lockedAmounts = (draft: OfferDraft, side: Side) => ({
	credits: hasAmount(draft[otherSide(side)].gems),
	gems: hasAmount(draft[otherSide(side)].credits),
});

/** Why the offer cannot be sent as it is, or null when it can. */
export function offerBlocker(draft: OfferDraft): string | null {
	if (isOfferEmpty(draft)) {
		return "Add an item, credits or gems to either side first.";
	}
	const amount = (value: string) => (hasAmount(value) ? Number(value) : 0);
	if (
		tradesCreditsForGems({
			myCredits: amount(draft.mine.credits),
			myGems: amount(draft.mine.gems),
			theirCredits: amount(draft.theirs.credits),
			theirGems: amount(draft.theirs.gems),
		})
	) {
		return CREDITS_FOR_GEMS_MESSAGE;
	}
	return null;
}

/** POST /api/market/trades body (empty amounts are 0). */
export function sendOfferBody(
	draft: OfferDraft,
	message: string,
	partner: string,
	secret: string
): SendOfferBody {
	return {
		message,
		myCredits: draft.mine.credits || 0,
		myGems: Number(draft.mine.gems) || 0,
		myItems: draft.mine.items,
		partner,
		secret,
		theirCredits: draft.theirs.credits || 0,
		theirGems: Number(draft.theirs.gems) || 0,
		theirItems: draft.theirs.items,
	};
}

/** Inventory entries not offered yet whose "quality name" contains `search` (any case). */
export function availableEntries(
	entries: InventoryEntry[],
	selected: string[],
	search: string
): InventoryEntry[] {
	const q = search.trim().toUpperCase();
	return entries.filter(
		(e) =>
			!selected.includes(e.inventoryItemId) &&
			`${e.item.quality} ${plainText(e.item.name)}`.toUpperCase().includes(q)
	);
}

/** Why "Auto add" cannot add `raw` items out of `available`, or null when it can. */
export function autoAddError(raw: string, available: number): string | null {
	const n = Number(raw);
	if (!Number.isInteger(n) || n <= 0) {
		return "Invalid input specified.";
	}
	if (n > available) {
		return "Not enough items to add.";
	}
	return null;
}
