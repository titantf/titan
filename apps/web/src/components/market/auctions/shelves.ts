// Shelves of a player's market stall: every active listing or auction uses
// one, a Shelf Expander adds more. Proposed numbers; move to
// `@hype/contracts/market-limits` when the server enforces them.

export const SHELF_RULES = {
	/** Shelves every player starts with. */
	base: 5,
	/** The most shelves a stall can have. */
	cap: 30,
	/**
	 * Shelves one expander adds, by quality. The old Backpack Expander gave
	 * +100 (Epic) and +200 (Legendary) backpack slots: same ratio.
	 */
	perExpander: { Epic: 1, Legendary: 2 } as Record<string, number>,
	/** Old backpack slots that count as one shelf when accounts move over. */
	slotsPerShelf: 100,
} as const;

export interface ShelfUsage {
	/** Shelves the stall has. */
	total: number;
	/** Active listings and auctions. Can be above `total` (see `over`). */
	used: number;
}

/**
 * - `free`: room for more than one more.
 * - `last`: exactly one shelf is free.
 * - `full`: nothing free, a new listing is refused.
 * - `over`: more in use than the stall has (listings from before the limit
 *   stay up; nothing new until the stall is under its limit again).
 */
export type ShelfState = "free" | "full" | "last" | "over";

export function shelfState({ total, used }: ShelfUsage): ShelfState {
	if (used > total) {
		return "over";
	}
	if (used === total) {
		return "full";
	}
	return total - used === 1 ? "last" : "free";
}

export const freeShelves = ({ total, used }: ShelfUsage): number =>
	Math.max(0, total - used);

/** "1 shelf", "5 shelves" */
export const shelfCount = (n: number): string =>
	`${n} ${n === 1 ? "shelf" : "shelves"}`;

/** "3 of 5 shelves used" */
export function shelfLabel({ total, used }: ShelfUsage): string {
	return `${used} of ${shelfCount(total)} used`;
}

/** Shelves an expander of this quality adds (0: not a Shelf Expander). */
export const expanderShelves = (quality: string): number =>
	SHELF_RULES.perExpander[quality] ?? 0;

export type ExpanderOutcome =
	| { ok: true; total: number }
	| { ok: false; reason: "cap" | "not-expander" };

/**
 * Using one expander on a stall with `total` shelves. Above the cap it is
 * refused and the item is not consumed, like the old Backpack Expander.
 */
export function applyExpander(total: number, quality: string): ExpanderOutcome {
	const add = expanderShelves(quality);
	if (add === 0) {
		return { ok: false, reason: "not-expander" };
	}
	if (total + add > SHELF_RULES.cap) {
		return { ok: false, reason: "cap" };
	}
	return { ok: true, total: total + add };
}

/**
 * Shelves of an account that used Backpack Expanders on the old site:
 * every 100 extra backpack slots become one shelf, up to the cap.
 */
export function shelvesFromBackpack(extraSlots: number): number {
	const earned = Math.floor(
		Math.max(0, extraSlots) / SHELF_RULES.slotsPerShelf
	);
	return Math.min(SHELF_RULES.cap, SHELF_RULES.base + earned);
}

/**
 * What "Use a Shelf Expander?" says before the player confirms: the shelves
 * before and after, that it costs no credits, that the item is used up and
 * how many are left, and whether a new listing fits afterwards.
 */
export function expanderConfirmText(
	usage: ShelfUsage,
	quality: string,
	owned: number
): string {
	const after = usage.total + expanderShelves(quality);
	const freeAfter = after - usage.used;
	const left = owned - 1;
	const kept =
		left <= 0
			? "It is your last one."
			: `You have ${owned}, ${left} ${left === 1 ? "is" : "are"} left after this.`;
	let room: string;
	if (freeAfter < 0) {
		room = `You will still have ${-freeAfter} more ${-freeAfter === 1 ? "listing" : "listings"} than shelves, so you cannot list a new item yet.`;
	} else if (freeAfter === 0) {
		room =
			"Every shelf is still in use after this, so a new listing needs one to free up.";
	} else {
		room = `${shelfCount(freeAfter)} ${freeAfter === 1 ? "is" : "are"} free after this.`;
	}
	return `Your stall goes from ${usage.total} to ${shelfCount(after)} for good. It costs no credits. The ${quality} Shelf Expander is used up and leaves your inventory. ${kept} ${room}`;
}

/**
 * Why an owned expander cannot be used though the stall is under the cap:
 * each one would take it past the cap. Null when one fits or none is owned.
 */
export function expanderTooBigText<T extends { item: { quality: string } }>(
	owned: T[],
	total: number
): string | null {
	if (owned.length === 0 || total >= SHELF_RULES.cap) {
		return null;
	}
	if (pickExpander(owned, total)) {
		return null;
	}
	const room = SHELF_RULES.cap - total;
	const [fits] = Object.entries(SHELF_RULES.perExpander)
		.filter(([, add]) => add <= room)
		.sort(([, a], [, b]) => a - b);
	const yours = `Yours ${owned.length === 1 ? "adds" : "add"} more than the ${shelfCount(room)} left before the ${SHELF_RULES.cap} shelf limit, so ${owned.length === 1 ? "it stays" : "they stay"} in your inventory.`;
	return fits
		? `${yours} The ${fits[0]} kind adds ${shelfCount(fits[1])} and fits.`
		: yours;
}

/** The toast when the server refuses an expander. Nothing is used up. */
export function expanderRefusedText(reason: "cap" | "not-expander"): string {
	return reason === "cap"
		? `Your stall cannot go past ${SHELF_RULES.cap} shelves. The Shelf Expander was not used and is still in your inventory.`
		: "That item is not a Shelf Expander. Nothing was used.";
}

/**
 * The owned expander to use next: the smallest one that still fits under the
 * cap, so a Legendary is not spent where an Epic does the job.
 */
export function pickExpander<T extends { item: { quality: string } }>(
	owned: T[],
	total: number
): T | null {
	const fitting = owned
		.filter((entry) => applyExpander(total, entry.item.quality).ok)
		.sort(
			(a, b) =>
				expanderShelves(a.item.quality) - expanderShelves(b.item.quality)
		);
	return fitting[0] ?? null;
}
