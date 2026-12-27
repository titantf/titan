"use client";

import type { MapMode, MapModeCount } from "@hype/contracts/maps";
import { MAP_SEARCH_MAX } from "@hype/contracts/maps-limits";
import { OptionSelect } from "@hype/ui/components/option-select";

import { FilterChip } from "@/components/site/filter-chip";
import { PhoneFilters } from "@/components/site/phone-filters";
import { RememberedReset } from "@/components/site/remembered-list";
import { SearchField, useTypedSearch } from "@/components/site/search-field";
import { countLabel } from "@/lib/format";

import { MODE_LABEL } from "../mode-meta";
import { chipModes, countAll } from "./filters";
import { type MapListState, SORT_LABEL, SORT_OPTIONS } from "./url-state";

/** How the toolbar asks for a new URL state. */
export type ListNavigate = (
	patch: Partial<MapListState>,
	options?: { replace?: boolean }
) => void;

/**
 * Search box: the list follows as you type (after a short pause) and on
 * Enter.
 */
function SearchBox({ q, navigate }: { q: string; navigate: ListNavigate }) {
	const typed = useTypedSearch(q, (next) =>
		navigate({ q: next }, { replace: true })
	);
	return (
		<search className="min-w-0 flex-1 sm:max-w-md">
			<SearchField
				{...typed}
				label="Search maps"
				maxLength={MAP_SEARCH_MAX}
				placeholder="Search by name or creator"
			/>
		</search>
	);
}

/**
 * Search and the mode chips, for the rows and the list. Chips list only the
 * modes present (with their counts for the current search), wrapping in place
 * on a computer; on a phone they open from a Filters button in the shared
 * sheet from the bottom. The mode stays in the address.
 */
export function MapToolbar({
	state,
	modes,
	navigate,
}: {
	state: MapListState;
	modes: readonly MapModeCount[];
	navigate: ListNavigate;
}) {
	const chips = chipModes(modes, state.mode);
	const all = countAll(modes);
	const pick = (mode: MapMode | null) => navigate({ mode });
	const hasChips = chips.length > 1 || state.mode !== null;
	const modeChips = (
		<fieldset
			aria-label="Filter by mode"
			className="flex min-w-0 flex-wrap gap-1.5"
		>
			<FilterChip
				aria-label={`All modes, ${countLabel(all, "map")}`}
				count={all}
				onClick={() => pick(null)}
				pressed={state.mode === null}
			>
				All modes
			</FilterChip>
			{chips.map((chip) => (
				<FilterChip
					aria-label={`${MODE_LABEL[chip.mode]}, ${countLabel(chip.count, "map")}`}
					count={chip.count}
					key={chip.mode}
					onClick={() => pick(state.mode === chip.mode ? null : chip.mode)}
					pressed={state.mode === chip.mode}
				>
					{MODE_LABEL[chip.mode]}
				</FilterChip>
			))}
		</fieldset>
	);
	return (
		<div className="space-y-3">
			<div className="flex items-center gap-2">
				<SearchBox navigate={navigate} q={state.q} />
				{hasChips ? (
					<PhoneFilters
						active={state.mode ? 1 : 0}
						onClear={() => pick(null)}
						showLabel="Show maps"
					>
						{modeChips}
					</PhoneFilters>
				) : null}
			</div>
			{hasChips ? <div className="hidden md:block">{modeChips}</div> : null}
		</div>
	);
}

/** "Sort by" of the full list; a row's "See all" picks its order here. */
export function MapSortSelect({
	sort,
	navigate,
}: {
	sort: MapListState["sort"];
	navigate: ListNavigate;
}) {
	return (
		<div className="flex items-center gap-2 max-sm:w-full max-[19rem]:flex-wrap">
			<label
				className="shrink-0 text-muted-foreground text-sm"
				htmlFor="map-sort"
			>
				Sort by
			</label>
			<OptionSelect
				className="w-full min-w-0 sm:w-60"
				id="map-sort"
				onValueChange={(next) =>
					navigate({ sort: next as MapListState["sort"] })
				}
				options={SORT_OPTIONS.map((value) => ({
					label: SORT_LABEL[value],
					value,
				}))}
				value={sort}
			/>
			<RememberedReset />
		</div>
	);
}
