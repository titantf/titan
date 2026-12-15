// Which flair items a player sees in a list: the one rule for every surface
// that lists flair (the server's GET /api/flair/mine catalogue, the Loadout's
// item picker, the Flair settings view, the season reward cards, the legends
// dressing room). Zod free, so client bundles import it.
//
// An item the player owns is always listed. Of the rest:
// - a birthday hat of a year still to come stays hidden (flairListed);
// - a season item is listed only while its season is open, that is while
//   the server says at least one contract of the season is enabled
//   (`open` on the item's FlairSeasonProgress entry, services/flair/season.ts).
//   No entry, or an entry that is not open, means not listed: a failed or
//   missing read never shows a reward nobody can earn. When the season's
//   contracts are enabled the entry turns open and the item comes back by
//   itself;
// - an event item (`event`, earned in a site event only) is listed only to
//   its owners, so an event that is not on yet shows nothing.
import { flairListed } from "./flair-birthday";
import type { FlairItem } from "./flair-item";

/** The part of a season progress entry the listing reads. */
export interface SeasonOpenEntry {
	itemId: string;
	/** True while at least one contract of the item's season is enabled. */
	open: boolean;
}

/** What a list needs to know about the player and the moment. */
export interface FlairListingContext {
	now: number;
	owned: ReadonlySet<string>;
	/**
	 * The season progress entries of GET /api/flair/mine (an array, or a Map's
	 * values: read once). Undefined (not loaded, failed, a surface with no
	 * player) lists no season item the player does not own.
	 */
	seasonProgress: Iterable<SeasonOpenEntry> | undefined;
}

/** The fields of an item the rule reads. */
type Listable = Pick<FlairItem, "birthday" | "event" | "id" | "season">;

/** Ids of the season items whose entry says open. */
const openSeasonItems = (
	seasonProgress: Iterable<SeasonOpenEntry> | undefined
): ReadonlySet<string> => {
	const open = new Set<string>();
	for (const entry of seasonProgress ?? []) {
		if (entry.open) {
			open.add(entry.itemId);
		}
	}
	return open;
};

/** The rule, with the open season items already read. */
const listed = (
	item: Listable,
	now: number,
	owned: ReadonlySet<string>,
	open: ReadonlySet<string>
): boolean =>
	owned.has(item.id) ||
	(item.event === undefined &&
		flairListed(item, now) &&
		(item.season === undefined || open.has(item.id)));

/** Whether `item` is listed for the player (see the rule at the top). */
export const flairListedFor = (
	item: Listable,
	{ now, owned, seasonProgress }: FlairListingContext
): boolean => listed(item, now, owned, openSeasonItems(seasonProgress));

/** The listed items of `items`, in their order. */
export const listFlair = <T extends Listable>(
	items: readonly T[],
	{ now, owned, seasonProgress }: FlairListingContext
): T[] => {
	const open = openSeasonItems(seasonProgress);
	return items.filter((i) => listed(i, now, owned, open));
};

/** A list with no player behind it: nothing owned, no season open. */
export const publicListing = (now: number): FlairListingContext => ({
	now,
	owned: new Set(),
	seasonProgress: undefined,
});
