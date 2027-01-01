// How many items a pick may hold (a giveaway takes up to GIVEAWAY_RULES.maxItems,
// a lottery contribution up to LOTTERY_RULES.maxItems): picks up to the
// limit ("Add all"), and the line under the form that names it.
import { ApiError } from "@/lib/api-client";
import { formatNumberFull } from "@/lib/format";

/**
 * Add the `found` items that are not picked yet, up to `maxItems` in all, in
 * the order they come.
 */
export function addAll<T extends { id: string }>(
	picked: readonly T[],
	found: readonly T[],
	maxItems?: number
): T[] {
	const have = new Set(picked.map((i) => i.id));
	const fresh = found.filter((i) => !have.has(i.id));
	const room =
		maxItems === undefined
			? fresh.length
			: Math.max(0, maxItems - picked.length);
	return [...picked, ...fresh.slice(0, room)];
}

/** Take `item` out of the pick, or add it when there is room. */
export const togglePick = <T extends { id: string }>(
	picked: readonly T[],
	item: T,
	maxItems?: number
): T[] =>
	picked.some((i) => i.id === item.id)
		? picked.filter((i) => i.id !== item.id)
		: addAll(picked, [item], maxItems);

/** The picks that are still in the list they came from: another player can take one first. */
export const stillThere = <T extends { id: string }>(
	picked: readonly T[],
	list: readonly { id: string }[]
): T[] => {
	const there = new Set(list.map((i) => i.id));
	return picked.filter((i) => there.has(i.id));
};

/**
 * The picks after the server refused them. An item that is gone (sold or
 * traded in another tab) is in no list any more, so nobody could take it out:
 * the pick starts again. Any other error keeps it for the next try.
 */
export const picksAfterRefusal = <T>(picked: T[], error: unknown): T[] =>
	error instanceof ApiError && error.code === "ITEM_UNAVAILABLE" ? [] : picked;

/** Every copy of every group as an item of its own ("Select all"), with its own number. */
export const copiesOf = <T extends { id: string; serial?: number | null }>(
	groups: readonly {
		ids: readonly string[];
		item: T;
		serials?: readonly (number | null)[];
	}[]
): T[] =>
	groups.flatMap(({ ids, item, serials }) =>
		ids.map((id, i) =>
			serials ? { ...item, id, serial: serials[i] } : { ...item, id }
		)
	);

const GIVEAWAY = { name: "A giveaway", todo: "create it" };
/** A lottery contribution, for `itemsLine`. */
export const CONTRIBUTION = { name: "A contribution", todo: "send it" };
/** Items a member adds to the prize pool of their guild, for `itemsLine`. */
export const POOL_ADD = { name: "One add", todo: "add them" };

/**
 * "1,200 of up to 5,000 items", or what to remove when there are too many.
 * `form` is what the items are for (a giveaway unless given).
 */
export function itemsLine(
	count: number,
	maxItems?: number,
	form = GIVEAWAY
): string {
	const n = formatNumberFull(count);
	if (maxItems === undefined) {
		return `${n} ${count === 1 ? "item" : "items"}`;
	}
	const cap = formatNumberFull(maxItems);
	if (count > maxItems) {
		return `${form.name} can hold at most ${cap} items. Remove ${formatNumberFull(count - maxItems)} to ${form.todo}.`;
	}
	return `${n} of up to ${cap} items`;
}
