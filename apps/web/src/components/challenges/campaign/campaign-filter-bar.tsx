"use client";

import { Button } from "@hype/ui/components/button";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { type ReactNode, useId } from "react";

import { SORT_WORDS } from "@/components/contracts-hub/hub-filter-words";
import { FilterChip } from "@/components/site/filter-chip";
import {
	FacetSelect,
	FilterField,
	SortSelect,
} from "@/components/site/filter-controls";
import { PhoneFilters } from "@/components/site/phone-filters";
import { PickedChips, type PickedFilter } from "@/components/site/picked-chips";
import { countLabel } from "@/lib/format";

import { FACET_ALL, FACET_LABELS, facetName } from "./campaign-filter-words";
import {
	activeFilterCount,
	CAMPAIGN_FACETS,
	type CampaignFilters,
	type CampaignResult,
	isChanged,
	NO_FILTERS,
	withoutFilters,
} from "./campaign-filters";
import { SHOW_CHOICES, SHOW_LABELS } from "./campaign-model";
import type { CampaignSort } from "./campaign-sort";

interface BarProps {
	/** Next to the quick filters: the event code button. */
	action: ReactNode;
	filters: CampaignFilters;
	/** Group names by id. */
	names: ReadonlyMap<string, string>;
	onChange: (next: CampaignFilters) => void;
	result: CampaignResult;
}

/** All, In Progress, Completed and Expired: always exactly one is on. */
function QuickFilters({
	filters,
	onChange,
	result,
}: Pick<BarProps, "filters" | "onChange" | "result">) {
	return (
		<fieldset aria-label="Which campaigns" className="flex flex-wrap gap-1.5">
			{SHOW_CHOICES.map((show) => {
				const pressed = filters.show === show;
				return (
					<FilterChip
						key={show}
						onClick={() => {
							if (!pressed) {
								onChange({ ...filters, show });
							}
						}}
						pressed={pressed}
					>
						{SHOW_LABELS[show]} ({result.shows[show]})
					</FilterChip>
				);
			})}
		</fieldset>
	);
}

/** Every filter that has something to filter; `stack` is the phone sheet. */
function Controls({
	filters,
	names,
	onChange,
	result,
	stack = false,
}: Omit<BarProps, "action"> & { stack?: boolean }) {
	const id = useId();
	return (
		<div
			className={
				stack ? "grid gap-4" : "flex flex-wrap items-end gap-x-3 gap-y-3"
			}
		>
			{CAMPAIGN_FACETS.map((facet) =>
				result.facets[facet] ? (
					<FilterField
						className={stack ? undefined : "min-w-35 max-w-44 flex-1"}
						htmlFor={`${id}-${facet}`}
						key={facet}
						label={FACET_LABELS[facet]}
					>
						<FacetSelect
							all={FACET_ALL[facet]}
							facets={result.facets[facet]}
							id={`${id}-${facet}`}
							name={(value) => facetName(facet, value, names)}
							onChange={(value) => onChange({ ...filters, [facet]: value })}
							value={filters[facet]}
						/>
					</FilterField>
				) : null
			)}
			{result.soon === null ? null : (
				<FilterField label="Time left">
					<FilterChip
						onClick={() => onChange({ ...filters, soon: !filters.soon })}
						pressed={filters.soon}
					>
						Ending soon ({result.soon})
					</FilterChip>
				</FilterField>
			)}
		</div>
	);
}

/** The filters that are on, each with the click that drops it. */
function pickedOf({
	filters,
	names,
	onChange,
}: Pick<BarProps, "filters" | "names" | "onChange">): PickedFilter[] {
	const picked = CAMPAIGN_FACETS.filter((facet) => filters[facet] !== "").map(
		(facet) => ({
			key: facet,
			label: FACET_LABELS[facet],
			onRemove: () => onChange({ ...filters, [facet]: "" }),
			value: facetName(facet, filters[facet], names),
		})
	);
	return filters.soon
		? [
				...picked,
				{
					key: "soon",
					label: "Time left",
					onRemove: () => onChange({ ...filters, soon: false }),
					value: "Ending soon",
				},
			]
		: picked;
}

/**
 * Above the campaign list (#1686): the quick filters, the filters with their
 * counts (a sheet from the bottom on phones), what is on now, and the order.
 */
export function CampaignFilterBar(props: BarProps) {
	const { action, filters, onChange, result } = props;
	const controls = { filters, names: props.names, onChange, result };
	const hasControls =
		result.soon !== null || Object.keys(result.facets).length > 0;
	const found = countLabel(result.total, "campaign");
	const sort = (className: string) => (
		<SortSelect<CampaignSort>
			className={className}
			label="Sort the campaigns"
			labels={SORT_WORDS}
			onChange={(next) => onChange({ ...filters, sort: next })}
			sort={filters.sort}
			sorts={result.sorts}
		/>
	);
	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<QuickFilters filters={filters} onChange={onChange} result={result} />
				{action}
			</div>
			{hasControls ? (
				<div className="hidden rounded-2xl bg-card p-3 md:block">
					<Controls {...controls} />
				</div>
			) : null}
			<div className="flex items-center gap-2 max-[19rem]:flex-wrap md:hidden">
				{hasControls ? (
					<PhoneFilters
						active={activeFilterCount(filters)}
						onClear={() => onChange(withoutFilters(filters))}
						showLabel={`Show ${found}`}
					>
						<Controls {...controls} stack />
					</PhoneFilters>
				) : null}
				{sort("min-w-0 flex-1")}
			</div>
			<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
				<p className="text-muted-foreground text-sm" role="status">
					{found}
				</p>
				<PickedChips picked={pickedOf(props)} />
				{isChanged(filters) ? (
					<Button
						onClick={(event) => {
							keepFocusNear(event);
							onChange(NO_FILTERS);
						}}
						size="sm"
						variant="ghost"
					>
						Clear all
					</Button>
				) : null}
				<div className="ml-auto hidden md:block">{sort("w-48")}</div>
			</div>
		</div>
	);
}
