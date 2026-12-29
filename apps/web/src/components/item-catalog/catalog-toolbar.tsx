"use client";

import {
	CATALOG_ORDERS,
	CATALOG_SOURCES,
	CATALOG_STATUS_LABEL,
	type CatalogOrder,
	type CatalogSource,
	type CatalogStatusFilter,
	type CatalogTradable,
} from "@hype/contracts/item-catalog";
import type { CatalogFacets } from "@hype/contracts/item-catalog-schemas";
import { typeFilterName } from "@hype/contracts/item-type-filter";
import { useCallback } from "react";

import { ListBar, type ListFilter } from "@/components/items/picker/list-bar";
import { sortList } from "@/components/items/picker/list-sort";
import { RememberedReset } from "@/components/site/remembered-list";
import { normalizeQuality, qualityColor } from "@/lib/items";

import {
	type CatalogListState,
	DEFAULT_LIST_STATE,
	SEARCH_MAX,
} from "./url-state";

/** How the toolbar asks for a new URL state. */
export type CatalogNavigate = (
	patch: Partial<CatalogListState>,
	options?: { replace?: boolean }
) => void;

const SORTS = sortList(CATALOG_ORDERS);

const SOURCE_NAMES: Readonly<Record<string, string>> = Object.fromEntries(
	CATALOG_SOURCES.map(({ id, label }) => [id, label])
);
/** Shorter than on an item's page: the filter's button cuts a longer name. */
const STATUS_NAMES: Readonly<Record<string, string>> = {
	gone: "Not obtainable",
	now: CATALOG_STATUS_LABEL.now,
};
const TRADABLE_NAMES: Readonly<Record<string, string>> = {
	no: "Not tradable",
	yes: "Tradable",
};

const values = (list: readonly string[]) => list.map((value) => ({ value }));
const SOURCES = values(CATALOG_SOURCES.map(({ id }) => id));
const STATUSES = values(["now", "gone"]);
const TRADABLE = values(["yes", "no"]);

export function catalogFilters(
	facets: CatalogFacets,
	state: CatalogListState,
	navigate: CatalogNavigate
): ListFilter[] {
	const filters: ListFilter[] = [
		{
			anyLabel: "All types",
			display: typeFilterName,
			facets: values(facets.types),
			label: "Type",
			onChange: (type) => navigate({ type }),
			value: state.type,
		},
		{
			anyLabel: "All rarities",
			colorOf: qualityColor,
			display: (quality) => normalizeQuality(quality) ?? quality,
			facets: values(facets.qualities),
			label: "Rarity",
			onChange: (quality) => navigate({ quality }),
			value: state.quality,
		},
		{
			anyLabel: "All sources",
			display: (id) => SOURCE_NAMES[id] ?? id,
			facets: SOURCES,
			label: "Source",
			onChange: (source) => navigate({ source: source as CatalogSource | "" }),
			value: state.source,
		},
		{
			anyLabel: "Any availability",
			display: (status) => STATUS_NAMES[status] ?? status,
			facets: STATUSES,
			label: "Availability",
			onChange: (status) => navigate({ status: status as CatalogStatusFilter }),
			value: state.status,
		},
		{
			anyLabel: "Tradable or not",
			display: (tradable) => TRADABLE_NAMES[tradable] ?? tradable,
			facets: TRADABLE,
			label: "Trading",
			onChange: (tradable) =>
				navigate({ tradable: tradable as CatalogTradable }),
			value: state.tradable,
		},
	];
	if (facets.seasons.length > 0 || state.season) {
		filters.push({
			anyLabel: "All events",
			facets: values(facets.seasons),
			label: "Event",
			onChange: (season) => navigate({ season }),
			value: state.season,
		});
	}
	return filters;
}

/** The shared bar (#1771) over the catalog. Every choice is in the address. */
export function CatalogToolbar({
	facets,
	state,
	total,
	navigate,
}: {
	facets: CatalogFacets;
	state: CatalogListState;
	total: number;
	navigate: CatalogNavigate;
}) {
	const search = useCallback(
		(q: string) => navigate({ q }, { replace: true }),
		[navigate]
	);
	return (
		<ListBar
			action={<RememberedReset />}
			filters={catalogFilters(facets, state, navigate)}
			onClear={() =>
				navigate({
					quality: DEFAULT_LIST_STATE.quality,
					season: DEFAULT_LIST_STATE.season,
					source: DEFAULT_LIST_STATE.source,
					status: DEFAULT_LIST_STATE.status,
					tradable: DEFAULT_LIST_STATE.tradable,
					type: DEFAULT_LIST_STATE.type,
				})
			}
			search={{
				max: SEARCH_MAX,
				onChange: search,
				placeholder: "Name, type or rarity",
				remote: true,
				value: state.q,
			}}
			shown={total}
			sort={{
				...SORTS,
				onChange: (sort) => navigate({ sort: sort as CatalogOrder }),
				value: state.sort,
			}}
		/>
	);
}
