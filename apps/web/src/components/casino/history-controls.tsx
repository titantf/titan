"use client";

import type { HistorySort } from "@hype/contracts/casino-history";
import {
	DEFAULT_HISTORY_SORT,
	HISTORY_SORTS,
} from "@hype/contracts/casino-history";
import type { ListOption } from "@hype/contracts/list-options";
import { pickFilter, pickOption } from "@hype/contracts/list-options";
import { searchWords } from "@hype/contracts/search-words";
import type { Route } from "next";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

import {
	ClearListFilters,
	ListFilter,
	ListSort,
	ListToolbar,
} from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";

/** One filter of a history (`?outcome=`, `?who=`). */
export interface HistoryFilter<V extends string> {
	allLabel: string;
	label: string;
	options: readonly ListOption<V>[];
	param: string;
}

/**
 * The search, order and filter of a casino history as the URL has them, and
 * the API params and query key part they make.
 */
export function useHistoryView<V extends string>(filter: HistoryFilter<V>) {
	const params = useSearchParams();
	const q = params.get("q")?.trim() ?? "";
	const searching = searchWords(q).length > 0;
	const sort: HistorySort = pickOption(
		params.get("sort"),
		HISTORY_SORTS,
		DEFAULT_HISTORY_SORT
	);
	const value = pickFilter(params.get(filter.param), filter.options);
	const api = {
		q: searching ? q : undefined,
		sort: sort === DEFAULT_HISTORY_SORT ? undefined : sort,
		[filter.param]: value,
	};
	return {
		api,
		key: [api.q, api.sort, value] as const,
		narrowed: searching || value !== undefined,
		q: searching ? q : "",
		sort,
		value,
	};
}

/**
 * Above a casino history: the search box, the filter (when `showFilter`),
 * the order and, while searching, how many rounds match.
 */
export function HistoryControls<V extends string>({
	filter,
	showFilter = true,
	view,
	total,
	noun,
	placeholder,
	path,
}: {
	filter: HistoryFilter<V>;
	showFilter?: boolean;
	view: ReturnType<typeof useHistoryView<V>>;
	/** Matches in all (first page of a search). */
	total: number | undefined;
	noun: readonly [string, string];
	placeholder: string;
	path: Route;
}) {
	return (
		<div className="space-y-2">
			<ListToolbar
				search={
					<ListSearch label={`Search ${noun[1]}`} placeholder={placeholder} />
				}
			>
				{showFilter ? (
					<ListFilter
						allLabel={filter.allLabel}
						label={filter.label}
						options={filter.options}
						param={filter.param}
						value={view.value ?? ""}
					/>
				) : null}
				<ListSort
					defaultValue={DEFAULT_HISTORY_SORT}
					options={HISTORY_SORTS}
					value={view.sort}
				/>
				<ClearListFilters params={[filter.param]} />
			</ListToolbar>
			{total === undefined ? null : (
				<SearchSummary
					clearHref={path}
					count={total}
					noun={noun}
					query={view.q}
				/>
			)}
		</div>
	);
}

/**
 * The "no match" state of a searched or filtered history (undefined for the
 * plain list, which keeps its own empty state).
 */
export function historyNoMatches(
	view: { narrowed: boolean; q: string },
	what: string,
	path: Route
): ReactNode {
	return view.narrowed ? (
		<NoMatches clearHref={path} query={view.q} what={what} />
	) : undefined;
}
