// What the staff order lists show for their filters (unit-tested in
// order-filters.test.ts). The queue endpoint returns every pending and failed
// delivery order (grouped per player), so filtering here covers all of it.
import { readPlayerQuery } from "@/components/admin/pickers/player-query";

export const ORDER_SORTS = ["queue", "oldest", "newest"] as const;
export type OrderSort = (typeof ORDER_SORTS)[number];

export const ORDER_SORT_LABELS: Record<OrderSort, string> = {
	newest: "Newest first",
	oldest: "Waiting longest",
	queue: "Pending first",
};

export interface OrderFilter {
	/** A player name, a SteamID in any format or a profile link; "" for all. */
	q?: string;
	sort: OrderSort;
	/** "all" or one order status. */
	status: string;
	/** "all" or one order type. */
	type: string;
}

interface Filterable {
	date: string;
	status: string;
	type: string;
	user?: { name: string; steamId: string };
}

/** Whether a row's player matches the search text (name part or exact SteamID). */
export function matchesPlayer(
	user: { name: string; steamId: string } | undefined,
	q: string | undefined
): boolean {
	const text = q?.trim() ?? "";
	if (!text) {
		return true;
	}
	if (!user) {
		return false;
	}
	const steamId = readPlayerQuery(text)?.steamId;
	if (steamId) {
		return user.steamId === steamId;
	}
	return user.name.toLowerCase().includes(text.toLowerCase());
}

/**
 * The rows that pass every filter, in the chosen order. "queue" keeps the
 * server's order (pending first, then the largest amount).
 */
export function filterOrders<T extends Filterable>(
	rows: readonly T[],
	filter: OrderFilter
): T[] {
	const shown = rows.filter(
		(r) =>
			(filter.type === "all" || r.type === filter.type) &&
			(filter.status === "all" || r.status === filter.status) &&
			matchesPlayer(r.user, filter.q)
	);
	if (filter.sort === "queue") {
		return shown;
	}
	const dir = filter.sort === "oldest" ? 1 : -1;
	return shown.sort((a, b) => dir * (Date.parse(a.date) - Date.parse(b.date)));
}

/** There are orders, and the filters let none of them through. */
export const hidesEveryOrder = <T extends Filterable>(
	rows: readonly T[] | undefined,
	filter: OrderFilter
): boolean =>
	rows !== undefined &&
	rows.length > 0 &&
	filterOrders(rows, filter).length === 0;

/** One order needs no filters, unless one that is on could hide it. */
export const showsOrderFilters = (
	count: number,
	filter: OrderFilter
): boolean =>
	count > 1 ||
	(count === 1 && (filter.type !== "all" || filter.status !== "all"));

/** Filter choices from the values present, with "All …" first. */
export function choicesOf(
	values: readonly string[],
	allLabel: string,
	label: (value: string) => string = (v) => v
): { label: string; value: string }[] {
	const seen = [...new Set(values)].sort();
	return [
		{ label: allLabel, value: "all" },
		...seen.map((value) => ({ label: label(value), value })),
	];
}
