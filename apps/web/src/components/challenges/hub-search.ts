// Challenge hub search: which challenge sets a query keeps. Pure, so the hub,
// its tabs and the category dialog all show the same sets.
import { filterByWords } from "@hype/contracts/search-words";

import type { Hub, HubCategory, HubSet, SetBucket } from "./types";

/**
 * What a set search reads: its category, its own name and description, the
 * host and the names of the challenges that are unlocked (locked ones show
 * as "???", so finding a set through them would give the secret away).
 */
export function setSearchText(category: HubCategory, set: HubSet): string {
	return [
		category.name,
		category.description,
		set.name,
		set.description,
		set.host?.name ?? "",
		...set.challenges.filter((c) => !c.locked).map((c) => c.name ?? ""),
	].join(" ");
}

/** The hub with only the sets that match `query` (all of them for none). */
export function searchHub(hub: Hub, query: string): Hub {
	return {
		...hub,
		categories: hub.categories.map((category) => ({
			...category,
			sets: filterByWords(category.sets, query, (set) =>
				setSearchText(category, set)
			),
		})),
	};
}

/** Sets of one tab: the bucket's sets, or every set for the leaderboard. */
export const setsIn = (
	category: HubCategory,
	bucket: SetBucket | "leaderboard"
): HubSet[] =>
	bucket === "leaderboard"
		? category.sets
		: category.sets.filter((s) => s.buckets.includes(bucket));

/** How many sets a tab shows. */
export const setCount = (hub: Hub, bucket: SetBucket | "leaderboard"): number =>
	hub.categories.reduce((n, c) => n + setsIn(c, bucket).length, 0);
