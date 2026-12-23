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

/**
 * What a list of sets shows: one bucket, `live` (every set that runs now:
 * live sets start on their own, so not started, running and paused are one
 * list), or every set for the leaderboard.
 */
export type SetList = SetBucket | "live" | "leaderboard";

const LIVE: readonly SetBucket[] = ["available", "active", "disabled"];

/**
 * The campaign of an event that runs now, which the viewer gets by joining
 * the event's server (#1495). Until then it is in none of their buckets.
 */
export const waitsForEvent = (set: HubSet): boolean =>
	!!set.event && set.buckets.length === 0 && !set.expired;

/** Sets of one tab: the bucket's sets, the live ones, or every set. */
export function setsIn(category: HubCategory, list: SetList): HubSet[] {
	if (list === "leaderboard") {
		return category.sets;
	}
	if (list === "live") {
		return category.sets.filter(
			(s) =>
				waitsForEvent(s) ||
				(!s.expired && s.buckets.some((b) => LIVE.includes(b)))
		);
	}
	return category.sets.filter((s) => s.buckets.includes(list));
}

/** How many sets a tab shows. */
export const setCount = (hub: Hub, list: SetList): number =>
	hub.categories.reduce((n, c) => n + setsIn(c, list).length, 0);
