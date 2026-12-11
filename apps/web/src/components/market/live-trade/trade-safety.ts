import { plainText } from "@hype/contracts/colour-codes";
// Safety maths of a live trade: what each side is worth, when the two sides
// are far apart, what changed since a player pressed Ready and whether an
// item was swapped for one that looks like it. Pure, and mirrored on the
// server (it decides which warnings a player must have seen).
import type { Offer, TradeItem } from "./types";

/** Gems count at the site's own exchange rate: 1 gem = $0.30 credits. */
export const GEM_VALUE_CENTS = 30;
/** Warn when a player gets back less than this share of what they give. */
export const UNEVEN_RATIO = 0.6;
/** ...and the gap is at least this many cents (small trades stay quiet). */
export const UNEVEN_MIN_GAP = 300;
/** Accounts younger than this get a "joined N days ago" note. */
export const NEW_ACCOUNT_DAYS = 7;

const DAY_MS = 86_400_000;

type ItemLookup = Record<string, TradeItem | undefined>;

export interface OfferValue {
	/** Cents: priced items + credits + gems at the exchange rate. */
	total: number;
	/** Items the market has no price for. They count as 0 in `total`. */
	unpriced: number;
}

/**
 * How a side's value is estimated. An item counts at its `value`: the
 * median price of its recent market sales, else its cheapest listing, else
 * its shop price (the server fills it in that order). Items with none of
 * the three are left out and counted in `unpriced`.
 */
export function estimateOffer(offer: Offer, items: ItemLookup): OfferValue {
	let total = offer.credits + offer.gems * GEM_VALUE_CENTS;
	let unpriced = 0;
	for (const id of offer.items) {
		const value = items[id]?.value;
		if (typeof value === "number") {
			total += value;
		} else {
			unpriced += 1;
		}
	}
	return { total, unpriced };
}

export type GapLevel = "none" | "uneven" | "nothing_back";

export interface ValueGap {
	/** Cents the viewer gives beyond what they get (never negative). */
	gap: number;
	get: OfferValue;
	give: OfferValue;
	level: GapLevel;
	/** Unpriced items on the side they get: the estimate may be too low. */
	unsure: boolean;
}

const nothing = (o: Offer) =>
	o.items.length === 0 && o.credits <= 0 && o.gems <= 0;

/**
 * Compares what the viewer gives with what they get. Only the player who
 * gives more is warned: `nothing_back` when the other side is empty,
 * `uneven` when they get under 60% of what they give and the gap is $3.00
 * or more.
 */
export function valueGap(give: Offer, get: Offer, items: ItemLookup): ValueGap {
	const giveValue = estimateOffer(give, items);
	const getValue = estimateOffer(get, items);
	const gap = Math.max(0, giveValue.total - getValue.total);
	let level: GapLevel = "none";
	if (!nothing(give) && nothing(get)) {
		level = "nothing_back";
	} else if (
		gap >= UNEVEN_MIN_GAP &&
		getValue.total < giveValue.total * UNEVEN_RATIO
	) {
		level = "uneven";
	}
	return {
		gap,
		get: getValue,
		give: giveValue,
		level,
		unsure: getValue.unpriced > 0,
	};
}

export interface OfferDiff {
	added: string[];
	/** [before, after] when the amount changed. */
	credits: [number, number] | null;
	gems: [number, number] | null;
	removed: string[];
}

/** What is different in `after` compared with `before`. */
export function diffOffers(before: Offer, after: Offer): OfferDiff {
	return {
		added: after.items.filter((id) => !before.items.includes(id)),
		credits:
			before.credits === after.credits ? null : [before.credits, after.credits],
		gems: before.gems === after.gems ? null : [before.gems, after.gems],
		removed: before.items.filter((id) => !after.items.includes(id)),
	};
}

export const isSameOffer = (diff: OfferDiff): boolean =>
	diff.added.length === 0 &&
	diff.removed.length === 0 &&
	diff.credits === null &&
	diff.gems === null;

export type SwapReason = "same_name" | "same_picture" | "similar_name";

export interface Swap {
	added: string;
	/** Cents the new item is worth less, null when either has no price. */
	drop: number | null;
	reason: SwapReason;
	removed: string;
}

const NOT_ALNUM = /[^a-z0-9]+/gu;
const plain = (name: string) => name.toLowerCase().replace(NOT_ALNUM, "");

/** Edit distance, capped: names two typos apart read as the same name. */
function editDistance(a: string, b: string): number {
	let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i += 1) {
		const row = [i];
		for (let j = 1; j <= b.length; j += 1) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			row[j] = Math.min(
				(prev[j] ?? 0) + 1,
				(row[j - 1] ?? 0) + 1,
				(prev[j - 1] ?? 0) + cost
			);
		}
		prev = row;
	}
	return prev[b.length] ?? 0;
}

/** Why two different items could be mistaken for each other, or null. */
export function lookAlike(a: TradeItem, b: TradeItem): SwapReason | null {
	if (a.inventoryItemId === b.inventoryItemId) {
		return null;
	}
	const nameA = plain(plainText(a.item.name));
	const nameB = plain(plainText(b.item.name));
	if (nameA === nameB) {
		return "same_name";
	}
	if (a.item.image && a.item.image === b.item.image) {
		return "same_picture";
	}
	const close =
		Math.min(nameA.length, nameB.length) >= 6 &&
		editDistance(nameA, nameB) <= 2;
	return close && a.item.type === b.item.type ? "similar_name" : null;
}

/**
 * Items that left the table since `before` and were replaced by a
 * look-alike that is not clearly worth more: the classic quick-switch.
 * A swap for a pricier look-alike is not reported.
 */
export function findSwaps(
	before: Offer,
	after: Offer,
	items: ItemLookup
): Swap[] {
	const diff = diffOffers(before, after);
	const swaps: Swap[] = [];
	const used = new Set<string>();
	for (const removedId of diff.removed) {
		const removed = items[removedId];
		if (!removed) {
			continue;
		}
		for (const addedId of diff.added) {
			const added = items[addedId];
			const reason = added && !used.has(addedId) && lookAlike(removed, added);
			if (!(added && reason)) {
				continue;
			}
			const drop =
				removed.value === null || added.value === null
					? null
					: removed.value - added.value;
			if (drop !== null && drop <= 0) {
				continue;
			}
			used.add(addedId);
			swaps.push({ added: addedId, drop, reason, removed: removedId });
			break;
		}
	}
	return swaps;
}

/** Whole days since the account was made, or null for an account that is not new. */
export function newAccountDays(joinedAt: string, now: number): number | null {
	const age = now - new Date(joinedAt).getTime();
	if (Number.isNaN(age) || age >= NEW_ACCOUNT_DAYS * DAY_MS) {
		return null;
	}
	return Math.max(0, Math.floor(age / DAY_MS));
}
