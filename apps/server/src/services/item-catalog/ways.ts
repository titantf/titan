// The ways to get an item (#1622), as plain data: making one, ordering and
// shortening a list, and what a list says about the item (obtainable now, no
// longer, or no known source). Pure: no database.
import { plainText } from "@hype/contracts/colour-codes";
import {
	CATALOG_SOURCE_IDS,
	type CatalogItemStatus,
	type CatalogSource,
	type CatalogWayState,
	catalogSourceLabel,
} from "@hype/contracts/item-catalog";
import type {
	CatalogWay,
	HowToGet,
} from "@hype/contracts/item-catalog-schemas";
import { contractWords } from "@hype/contracts/law-words";
import type { mongoose } from "@hype/db";

/** Ways of one source and state an item lists before "And 12 more". */
export const WAYS_PER_SOURCE = 6;

/** A way that works now, unless `more` says otherwise. */
export const makeWay = (
	source: CatalogSource,
	label: string,
	more: Partial<Omit<CatalogWay, "label" | "source">> = {}
): CatalogWay => ({
	chance: null,
	detail: "",
	href: null,
	price: null,
	state: "now",
	...more,
	label,
	source,
});

/** What one part of the site says about the items it gives out. */
export interface WayTable {
	/**
	 * Items a reward that has not opened yet will give. Players are not told
	 * (that would spoil it), and staff do not see them as "no known source".
	 */
	planned: Set<string>;
	ways: Map<string, CatalogWay[]>;
}

export const newWayTable = (): WayTable => ({
	planned: new Set(),
	ways: new Map(),
});

export function addWay(table: WayTable, itemId: unknown, way: CatalogWay) {
	const id = String(itemId);
	const list = table.ways.get(id);
	if (list) {
		list.push(way);
	} else {
		table.ways.set(id, [way]);
	}
}

/** All of `tables` as one. */
export function joinTables(tables: readonly WayTable[]): WayTable {
	const out = newWayTable();
	for (const table of tables) {
		for (const id of table.planned) {
			out.planned.add(id);
		}
		for (const [id, ways] of table.ways) {
			for (const way of ways) {
				addWay(out, id, way);
			}
		}
	}
	return out;
}

/** "x3", or "" for a single copy. */
export const timesText = (quantity: number | null | undefined): string =>
	quantity && quantity > 1 ? `x${quantity}` : "";

/** An id as a reward table's row holds it. */
export type RowId = mongoose.Types.ObjectId;

/** A campaign's or contract's name as players read it, in quotes. */
export const quotedName = (name: string | null | undefined): string => {
	const text = contractWords(plainText(name)).trim();
	return text ? ` "${text}"` : "";
};

const STATE_RANK: Record<CatalogWayState, number> = {
	info: 2,
	now: 0,
	past: 1,
};

/** Now, then past, then the rest; inside each the order of the sources. */
const byStateAndSource = (a: CatalogWay, b: CatalogWay): number =>
	STATE_RANK[a.state] - STATE_RANK[b.state] ||
	CATALOG_SOURCE_IDS.indexOf(a.source) - CATALOG_SOURCE_IDS.indexOf(b.source);

/**
 * The list an item shows: each way once, in order, and at most
 * WAYS_PER_SOURCE of one source and state, with a last line that counts the
 * others (a chest can be the reward of hundreds of contracts).
 */
export function tidyWays(ways: readonly CatalogWay[]): CatalogWay[] {
	const seen = new Set<string>();
	const groups = new Map<string, CatalogWay[]>();
	for (const way of [...ways].sort(byStateAndSource)) {
		const group = `${way.state}:${way.source}`;
		const key = `${group}:${way.label}`;
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		groups.set(group, [...(groups.get(group) ?? []), way]);
	}
	return [...groups.values()].flatMap((group) => {
		const [first] = group;
		// One line for one more way would take the room of the way itself.
		if (!first || group.length <= WAYS_PER_SOURCE + 1) {
			return group;
		}
		const rest = group.length - WAYS_PER_SOURCE;
		return [
			...group.slice(0, WAYS_PER_SOURCE),
			makeWay(
				first.source,
				`And ${rest} more (${catalogSourceLabel(first.source).toLowerCase()})`,
				{ state: first.state }
			),
		];
	});
}

/** Whether players can get an item with these ways. */
export function statusOf(ways: readonly CatalogWay[]): CatalogItemStatus {
	if (ways.some((way) => way.state === "now")) {
		return "now";
	}
	return ways.some((way) => way.state === "past") ? "gone" : "unknown";
}

/** The sources of an item with these ways, each once, in the filter's order. */
export function sourcesOf(ways: readonly CatalogWay[]): CatalogSource[] {
	const sources = new Set(ways.map((way) => way.source));
	return CATALOG_SOURCE_IDS.filter((id) => sources.has(id));
}

/** The one line of the item popover: the first way of a tidy list. */
export function howToGetOf(ways: readonly CatalogWay[]): HowToGet {
	const status = statusOf(ways);
	const state = status === "now" ? "now" : "past";
	const told = ways.filter((way) => way.state === state);
	return {
		more: Math.max(0, told.length - 1),
		status,
		way: told[0] ?? null,
	};
}

/** The Marketplace line, or null when nobody sells the item. */
export const marketWay = (
	itemId: string,
	listed: { lowest: number | null; n: number } | undefined
): CatalogWay | null =>
	listed && listed.n > 0
		? makeWay("market", "Market", {
				detail: `${listed.n} for sale`,
				href: `/market/${itemId}`,
				price:
					listed.lowest === null
						? null
						: { amount: listed.lowest, currency: "credits" },
				state: "info",
			})
		: null;
