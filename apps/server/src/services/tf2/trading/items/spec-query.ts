// MongoDB filters for the item matching rule of specSatisfies
// (@hype/contracts/tf2-trading/match): a candidate satisfies a requirement
// when every attribute the requirement sets has the same value on the
// candidate. spec-query.test.ts checks the two agree.

import type { ItemFilter } from "@hype/contracts/tf2-trading/item-spec";
import {
	itemFilterSchema,
	SPEC_ATTRIBUTES,
} from "@hype/contracts/tf2-trading/item-spec";

/** A MongoDB filter built field by field, dotted paths included. */
export type FieldFilter = Record<string, unknown>;

const ITEM_FILTER_KEYS = Object.keys(
	itemFilterSchema.shape
) as (keyof ItemFilter)[];

/**
 * What a search looks for: the item filter of the query, and the defindexes
 * a name search stands for (undefined when no name was searched).
 */
export interface ItemSearch {
	defindexes?: readonly number[];
	filter: ItemFilter;
}

/** The item filter fields of a browse query, without paging and the like. */
export function pickItemFilter(query: ItemFilter): ItemFilter {
	const filter: Record<string, unknown> = {};
	for (const key of ITEM_FILTER_KEYS) {
		if (query[key] !== undefined) {
			filter[key] = query[key];
		}
	}
	return filter as ItemFilter;
}

/** True when the search narrows nothing: every post matches. */
export function isOpenSearch(search: ItemSearch): boolean {
	return (
		search.defindexes === undefined && Object.keys(search.filter).length === 0
	);
}

function path(prefix: string, field: string): string {
	return prefix ? `${prefix}.${field}` : field;
}

/** The defindex condition of a search: the filter's own, else the named ones. */
function defindexCondition(search: ItemSearch): unknown {
	if (search.filter.defindex !== undefined) {
		return search.defindexes &&
			!search.defindexes.includes(search.filter.defindex)
			? { $in: [] }
			: search.filter.defindex;
	}
	return search.defindexes ? { $in: [...search.defindexes] } : undefined;
}

/**
 * Stored items (at `prefix`, a described item) that satisfy the search as a
 * requirement: listing haves, sell orders.
 */
export function satisfiesFilter(
	prefix: string,
	search: ItemSearch
): FieldFilter {
	const query: FieldFilter = {};
	const defindex = defindexCondition(search);
	if (defindex !== undefined) {
		query[path(prefix, "spec.defindex")] = defindex;
	}
	for (const field of SPEC_ATTRIBUTES) {
		const value = search.filter[field];
		if (value !== undefined) {
			query[path(prefix, `spec.${field}`)] = value;
		}
	}
	if (search.filter.class) {
		query[path(prefix, "classes")] = search.filter.class;
	}
	return query;
}

/**
 * How to treat attributes the candidate leaves out. "absent": the candidate is
 * a concrete item that lacks them, so requirements fixing them do not match.
 * "any": the candidate is a search filter that does not care.
 */
export type UnsetAttributes = "absent" | "any";

/**
 * Stored requirements (at `prefix`, a described item) that the searched item
 * would satisfy: listing wants, buy orders.
 */
export function acceptsFilter(
	prefix: string,
	search: ItemSearch,
	unset: UnsetAttributes
): FieldFilter {
	const query: FieldFilter = {};
	const defindex = defindexCondition(search);
	if (defindex !== undefined) {
		query[path(prefix, "spec.defindex")] = defindex;
	}
	for (const field of SPEC_ATTRIBUTES) {
		const value = search.filter[field];
		const key = path(prefix, `spec.${field}`);
		if (value !== undefined) {
			// The requirement leaves the attribute open or asks for this value.
			query[key] = { $in: [null, value] };
		} else if (unset === "absent") {
			query[key] = null;
		}
	}
	if (search.filter.class) {
		query[path(prefix, "classes")] = search.filter.class;
	}
	return query;
}
