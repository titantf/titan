// How a drops feed row was received, in plain words, and the feed's filter
// state as it sits in the URL. Pure: the row component turns the parts into
// chips (see ../history/event-text.ts for `Part`).
import type { DropRow } from "@hype/contracts/item-history";
import type { DropHow } from "@hype/contracts/item-history-limits";
import {
	DROP_HOWS,
	DROPS_PAGE_SIZE,
} from "@hype/contracts/item-history-limits";
import type { ItemQuality } from "@hype/contracts/items";
import { ITEM_QUALITIES, normalizeQuality } from "@hype/contracts/items";

import type { Part } from "../history/event-text";

/** What the player was doing, for rewards (`DropRow.activity`). */
const REWARD_OF: Record<string, string> = {
	battlepass: "battle pass reward",
	challenge: "challenge reward",
	"community-challenge": "community challenge reward",
	contract: "contract reward",
	game: "reward",
	"level-up": "level up reward",
	mission: "mission reward",
	quest: "quest reward",
	"reward-chest": "reward chest",
	"weekly-playtime": "weekly play time reward",
};

const CRAFT_OF: Record<string, string> = {
	"card-set": "crafted from a card set",
};

/** The verb of each kind of row; rewards and crafts may name the activity. */
const HOW_TEXT: Record<DropHow, (row: DropRow) => string> = {
	craft: (row) => CRAFT_OF[row.activity ?? ""] ?? "crafted",
	drop: () => "dropped",
	reward: (row) => REWARD_OF[row.activity ?? ""] ?? "reward",
	unbox: () => "unboxed",
};

/** "unboxed from Supply Chest on Dodgeball #1 (tfdb_octagon)". */
export function dropParts(row: DropRow): Part[] {
	const parts: Part[] = [HOW_TEXT[row.how](row)];
	if (row.source) {
		parts.push(" from ", { item: row.source });
	}
	if (row.server?.name) {
		parts.push(
			row.server.map
				? ` on ${row.server.name} (${row.server.map})`
				: ` on ${row.server.name}`
		);
	}
	return parts;
}

/* --------------------------------- filters -------------------------------- */

/** The feed's two API reads (the server page and the browser ask alike). */
export const DROPS_PATH = "/api/items/drops";
export const DROPS_SUMMARY_PATH = "/api/items/drops/summary";

export interface DropFilters {
	how: DropHow | null;
	/** Null is the default view: notable rows only. */
	quality: ItemQuality | null;
}

export const HOW_CHIPS: readonly { label: string; value: DropHow | null }[] = [
	{ label: "All", value: null },
	{ label: "Drops", value: "drop" },
	{ label: "Unboxes", value: "unbox" },
	{ label: "Crafts", value: "craft" },
	{ label: "Rewards", value: "reward" },
];

type RawParam = string | string[] | undefined;

const one = (value: RawParam): string | undefined =>
	Array.isArray(value) ? value[0] : value;

/** Filters from the page's query (`?how=unbox&quality=Rare`); bad values are ignored. */
export function parseDropFilters(query: {
	how?: RawParam;
	quality?: RawParam;
}): DropFilters {
	const how = one(query.how);
	return {
		how: (DROP_HOWS as readonly string[]).includes(how ?? "")
			? (how as DropHow)
			: null,
		quality: normalizeQuality(one(query.quality)),
	};
}

/** A filter state as query keys (absent keys are left out). */
const dropQuery = (
	filters: DropFilters
): { how?: DropHow; quality?: ItemQuality } => ({
	...(filters.how ? { how: filters.how } : {}),
	...(filters.quality ? { quality: filters.quality } : {}),
});

/** The API query of one page of a filter state (the server page and the browser ask alike). */
export const dropsApiQuery = (filters: DropFilters) => ({
	...dropQuery(filters),
	limit: DROPS_PAGE_SIZE,
});

/** `/drops?how=unbox&quality=Rare`; the default view is plain `/drops`. */
export function dropsHref(filters: DropFilters): string {
	const params = new URLSearchParams(dropQuery(filters));
	const query = params.toString();
	return query ? `/drops?${query}` : "/drops";
}

/** Options of the minimum quality control, lowest first. */
export const QUALITY_OPTIONS: readonly ItemQuality[] = ITEM_QUALITIES;

/**
 * Rows of `fresh` that are newer than `newestId`, newest first. Feed ids are
 * ObjectIds: 24 hex characters that grow with time, so text order is time
 * order. Without a newest id every row is new.
 */
export function newerThan<T extends { id: string }>(
	fresh: readonly T[],
	newestId: string | null
): T[] {
	return newestId ? fresh.filter((row) => row.id > newestId) : [...fresh];
}

/** `first` then `rest`, each id once (the first sighting wins). */
export function mergeById<T extends { id: string }>(
	first: readonly T[],
	rest: readonly T[]
): T[] {
	const seen = new Set<string>();
	const merged: T[] = [];
	for (const row of [...first, ...rest]) {
		if (!seen.has(row.id)) {
			seen.add(row.id);
			merged.push(row);
		}
	}
	return merged;
}
