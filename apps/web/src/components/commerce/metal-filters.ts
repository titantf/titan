// Filters of the metal orders waiting for a staff confirmation: player search,
// payout kind and order. Pure, so it is unit tested; the queue is small and
// comes whole, so it filters in the browser.
import { matchesPlayer } from "./order-filters";

export type MetalWant = "all" | "credits" | "gems";
export type MetalSort = "closing" | "newest" | "oldest";

export const METAL_WANTS: { label: string; value: MetalWant }[] = [
	{ label: "Any payout", value: "all" },
	{ label: "Gems", value: "gems" },
	{ label: "Credits", value: "credits" },
];

export const METAL_SORTS: { label: string; value: MetalSort }[] = [
	{ label: "Closing soonest", value: "closing" },
	{ label: "Newest first", value: "newest" },
	{ label: "Oldest first", value: "oldest" },
];

interface MetalRow {
	createdAt: string;
	expiresAt: string;
	user: { name: string; steamId: string };
	want: string;
}

const time = (iso: string) => new Date(iso).getTime() || 0;

const ORDER: Record<MetalSort, (a: MetalRow, b: MetalRow) => number> = {
	closing: (a, b) => time(a.expiresAt) - time(b.expiresAt),
	newest: (a, b) => time(b.createdAt) - time(a.createdAt),
	oldest: (a, b) => time(a.createdAt) - time(b.createdAt),
};

/** `value` when it is one of the choices, else the first choice. */
export function choiceOf<T extends string>(
	choices: readonly { value: T }[],
	value: string
): T {
	const found = choices.find((c) => c.value === value);
	return (found ?? (choices[0] as { value: T })).value;
}

/**
 * One order needs no search or filter. But one that is on stays in reach: it
 * can hide the last order that waits.
 */
export const showsMetalTools = (
	count: number,
	filter: { q: string; want: MetalWant }
): boolean => count > 1 || filter.q !== "" || filter.want !== "all";

/** The orders that pass the search and payout filter, in the chosen order. */
export function filterMetalOrders<T extends MetalRow>(
	rows: readonly T[],
	filter: { q: string; sort: MetalSort; want: MetalWant }
): T[] {
	return rows
		.filter(
			(r) =>
				(filter.want === "all" || r.want === filter.want) &&
				matchesPlayer(r.user, filter.q)
		)
		.sort(ORDER[filter.sort]);
}
