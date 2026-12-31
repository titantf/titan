import {
	CREDITS_FOR_GEMS_MESSAGE,
	TRADE_MAX_ITEMS_PER_SIDE,
	tradesCreditsForGems,
} from "@hype/contracts/market-limits";
import { plainEnglish, type Translate } from "@/i18n/translate";
// Pure model of a trade offer being built (unit-tested in offer-draft.test.ts).
import { itemSearch } from "../../items/picker/model";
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

/** Everything of an offer that is typed or picked, as the page keeps it. */
export interface OfferForm extends OfferDraft {
	asGift: boolean;
	message: string;
}

/** The offer a page opens with: `theirs` and `mine` are items already on it. */
export const startOffer = (
	theirs: readonly string[] = [],
	mine: readonly string[] = []
): OfferForm => ({
	asGift: false,
	message: "",
	mine: { ...EMPTY_DRAFT.mine, items: [...mine] },
	theirs: { ...EMPTY_DRAFT.theirs, items: [...theirs] },
});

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

/**
 * The offer may be sent as a gift (#1351): you give at least one item and
 * ask for nothing back.
 */
export const canGift = (draft: OfferDraft) =>
	draft.mine.items.length > 0 &&
	draft.theirs.items.length === 0 &&
	!hasAmount(draft.theirs.credits) &&
	!hasAmount(draft.theirs.gems);

const otherSide = (side: Side): Side => (side === "mine" ? "theirs" : "mine");

/**
 * Credits never buy gems: the amounts `side` may not add because the other
 * side already has the opposite currency.
 */
export const lockedAmounts = (draft: OfferDraft, side: Side) => ({
	credits: hasAmount(draft[otherSide(side)].gems),
	gems: hasAmount(draft[otherSide(side)].credits),
});

/** How many more items a side that holds `count` can take. */
export const roomFor = (count: number) =>
	Math.max(0, TRADE_MAX_ITEMS_PER_SIDE - count);

/** A side's items with `ids` after them, stopping at the limit per side. */
export const withItems = (items: string[], ids: string[]): string[] => [
	...items,
	...ids.slice(0, roomFor(items.length)),
];

/**
 * Offered ids that the side's loaded inventory does not list: sold, listed or
 * traded since they were added, or left out of a list that is too long. They
 * have no tile, so the panel names them on their own. Nothing while it loads.
 */
export const unlistedItems = (
	ids: string[],
	entries: InventoryEntry[] | undefined
): string[] => {
	if (!entries) {
		return [];
	}
	const listed = new Set(entries.map((e) => e.inventoryItemId));
	return ids.filter((id) => !listed.has(id));
};

/** "12 / 200 items" of one side. */
export const sideCount = (count: number, t: Translate = plainEnglish) =>
	t("{count} / {max} items", { count, max: TRADE_MAX_ITEMS_PER_SIDE });

/** Said where items are picked once the side is full. */
export const sideFull = (t: Translate = plainEnglish) =>
	t("Limit reached: at most {max} items per side. Remove one to add another.", {
		max: TRADE_MAX_ITEMS_PER_SIDE,
	});

/** Why the offer cannot be sent as it is, or null when it can. */
export function offerBlocker(
	draft: OfferDraft,
	t: Translate = plainEnglish
): string | null {
	if (isOfferEmpty(draft)) {
		return t("Add an item, credits or gems to either side first.");
	}
	for (const side of ["mine", "theirs"] as const) {
		const over = draft[side].items.length - TRADE_MAX_ITEMS_PER_SIDE;
		if (over > 0) {
			const values = { max: TRADE_MAX_ITEMS_PER_SIDE, over };
			return side === "mine"
				? t(
						"At most {max} items per side. Remove {over} from your side.",
						values
					)
				: t(
						"At most {max} items per side. Remove {over} from their side.",
						values
					);
		}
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
		return t(CREDITS_FOR_GEMS_MESSAGE);
	}
	return null;
}

/** POST /api/market/trades body (empty amounts are 0). */
export function sendOfferBody(
	draft: OfferDraft,
	message: string,
	partner: string,
	secret: string,
	gift = false
): SendOfferBody {
	return {
		...(gift && canGift(draft) ? { gift: true } : {}),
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

/**
 * Inventory entries not offered yet that match `search` the way the item
 * picker does (every word in the name, type or quality, any case).
 */
export function availableEntries(
	entries: InventoryEntry[],
	selected: string[],
	search: string
): InventoryEntry[] {
	const found = itemSearch(search);
	return entries.filter(
		(e) =>
			!selected.includes(e.inventoryItemId) &&
			found({
				id: e.inventoryItemId,
				image: e.item.image,
				name: e.item.name,
				quality: e.item.quality,
				type: e.item.type,
			})
	);
}

/**
 * What "Auto add" may put on `side`, in the order of the list: entries that
 * match `search` and can be traded. Your own favourites are left out (#5008):
 * you only give one away when you pick it yourself.
 */
export const autoAddEntries = (
	entries: InventoryEntry[],
	selected: string[],
	search: string,
	side: Side
): InventoryEntry[] =>
	availableEntries(
		entries.filter(
			(e) => !(e.refusals?.trade || (side === "mine" && e.favourite))
		),
		selected,
		search
	);

/**
 * Why "Auto add" cannot add `raw` items out of `available` to a side that
 * holds `count` already, or null when it can.
 */
export function autoAddError(
	raw: string,
	available: number,
	count: number,
	t: Translate = plainEnglish
): string | null {
	const n = Number(raw);
	if (!Number.isInteger(n) || n <= 0) {
		return t("Invalid input specified.");
	}
	if (n > available) {
		return t("Not enough items to add.");
	}
	const room = roomFor(count);
	if (room === 0) {
		return sideFull(t);
	}
	if (n > room) {
		return t("At most {max} items per side: you can add {room} more.", {
			max: TRADE_MAX_ITEMS_PER_SIDE,
			room,
		});
	}
	return null;
}
