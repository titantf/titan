// How a drops feed row was received, in plain words, and the feed's filter
// state as it sits in the URL. Pure: the row component turns the parts into
// chips (see ../history/event-text.ts for `Part`).
import type { DropRow, DropsPage } from "@hype/contracts/item-history";
import {
	DROP_HOWS,
	DROPS_PAGE_SIZE,
	type DropHow,
} from "@hype/contracts/item-history-limits";
import type { ItemGiftView, ItemGiver } from "@hype/contracts/item-origin";
import { sourceKindOf, sourceLine } from "@hype/contracts/item-source";
import {
	ITEM_QUALITIES,
	type ItemQuality,
	normalizeQuality,
} from "@hype/contracts/items";
import { playedMapName } from "@hype/contracts/map-names";

import { GIFT_FOR } from "../gift-for";
import type { Part } from "../history/event-text";

/** The verb of each kind of row, when nothing says what the player did. */
const HOW_TEXT: Record<DropHow, string> = {
	craft: "crafted",
	drop: "dropped",
	gift: "received as a gift",
	reward: "reward",
	unbox: "unboxed",
};

/**
 * What the player did for it, in the site's one wording (#1963): "reached
 * level 42". A row that names what the item came out of keeps its verb
 * ("unboxed from Supply Chest"), and so does one that does not say how.
 */
function howText({ activity, earned, how, source }: DropRow): string {
	const kind = sourceKindOf(activity);
	const known = earned ?? (kind ? { kind } : null);
	if (!known || source || how === "gift" || how === "unbox") {
		return HOW_TEXT[how];
	}
	const line = sourceLine(known);
	return `${line.charAt(0).toLowerCase()}${line.slice(1)}`;
}

/** "unboxed from Supply Chest on [HK] Dodgeball (Octagon)". */
export function dropParts(row: DropRow): Part[] {
	const parts: Part[] = [howText(row)];
	if (row.source) {
		parts.push(" from ", { item: row.source });
	}
	if (row.server?.name) {
		parts.push(
			row.server.map
				? ` on ${row.server.name} (${playedMapName(row.server.map)})`
				: ` on ${row.server.name}`
		);
	}
	return parts;
}

/** A giver as a sentence part: the API only names a giver who is public. */
const giverPart = (giver: ItemGiver): Part => ({
	player: { ...giver, private: false },
});

/**
 * A gift row (#1061): "Dana gifted Frying Pan to Alex for Secret Santa",
 * "Alex won Frying Pan in a giveaway by Dana", "Alex received Frying Pan as
 * a staff grant". A giver the API does not name (unknown, or a staff
 * member) is left out of the sentence.
 */
function giftParts(row: DropRow, gift: ItemGiftView): Part[] {
	const player: Part = { player: row.player };
	const item: Part = { item: row.item };
	const giver = gift.giver ? giverPart(gift.giver) : null;
	if (gift.kind === "staff-grant") {
		return [player, " received ", item, " as a staff grant"];
	}
	if (gift.kind === "giveaway") {
		const won: Part[] = [player, " won ", item, " in a giveaway"];
		return giver ? [...won, " by ", giver] : won;
	}
	const parts: Part[] = giver
		? [giver, " gifted ", item, " to ", player]
		: [player, " received ", item, " as a gift"];
	const occasion = gift.via ? GIFT_FOR[gift.via] : undefined;
	return occasion ? [...parts, occasion] : parts;
}

/**
 * The whole sentence of a row: "Dana unboxed from Supply Chest", or a gift's
 * own wording ("Dana gifted Frying Pan to Alex").
 */
export function dropStory(row: DropRow): Part[] {
	return row.gift
		? giftParts(row, row.gift)
		: [{ player: row.player }, " ", ...dropParts(row)];
}

/* --------------------------------- filters -------------------------------- */

/** The feed's two API reads (the server page and the browser ask alike). */
export const DROPS_PATH = "/api/items/drops";
export const DROPS_SUMMARY_PATH = "/api/items/drops/summary";
/** The signed-in player's own drops of this week (#157). */
export const WEEKLY_DROPS_PATH = "/api/items/drops/weekly";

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
	{ label: "Gifts", value: "gift" },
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

/* ------------------------------ rows that arrive ----------------------------- */

/** What arrived while the page was open. */
export interface ArrivedDrops {
	/** The list starts over with this page once the reader sees the new rows. */
	restart: DropsPage | null;
	/** Newest first. */
	rows: DropRow[];
}

export const NONE_ARRIVED: ArrivedDrops = { restart: null, rows: [] };
/** Rows that may lie on top of the list before it starts over. */
export const MAX_ARRIVED = 100;

/**
 * `seen` with what is new in `page`, the newest page of the feed. The list
 * starts over when it has grown too long, and when more came than one page
 * holds, as after an hour in a hidden tab: the rows in between would be missing.
 */
export function addArrived(
	seen: ArrivedDrops,
	page: DropsPage,
	newestLoaded: string | null
): ArrivedDrops {
	const newer = newerThan(page.items, seen.rows[0]?.id ?? newestLoaded);
	const rows = mergeById(newer, seen.rows);
	const missed =
		page.nextCursor !== null &&
		newer.length > 0 &&
		newer.length === page.items.length;
	const over = seen.restart !== null || missed || rows.length > MAX_ARRIVED;
	return { restart: over ? page : null, rows };
}
