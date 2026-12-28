"use client";

// The sort, filters and switches of `ListBar`, in its row on a wide screen
// and under each other in the phone's drawer.

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { OnDemandSelect } from "@/components/core/on-demand-select";

import { FacetSelect, FilterField, FilterPill } from "./facet-select";
import type { FilterValue } from "./model";

/** One filter of the bar: one of `facets`, or "" for all of them. */
export interface ListFilter {
	/** What "" is called ("All rarities"). */
	anyLabel: string;
	/** A dot in this colour before each value; null is a soft grey dot. */
	colorOf?: (value: string) => string | null;
	display?: (value: string) => string;
	facets: readonly FilterValue[];
	label: string;
	onChange: (value: string) => void;
	value: string;
}

/** A filter that is on or off ("Tradable only"). */
export interface ListPill {
	label: string;
	on: boolean;
	onChange: (on: boolean) => void;
}

export interface ListSort {
	labels: Readonly<Record<string, string>>;
	onChange: (sort: string) => void;
	options: readonly string[];
	value: string;
}

/** Everything a list lets you choose, besides the search. */
export interface ListChoices {
	/** What only one list has (a price range); `true` in the drawer. */
	extra?: (inDrawer: boolean) => ReactNode;
	/** How many filters of `extra` are on. */
	extraOn?: number;
	filters: readonly ListFilter[];
	pills?: readonly ListPill[];
	sort?: ListSort;
}

function SortSelect({ labels, onChange, options, value }: ListSort) {
	return (
		<OnDemandSelect
			aria-label="Sort"
			className="w-full min-w-0"
			face={labels[value] ?? "Sort"}
			onChange={onChange}
			rows={options.map((option) => ({
				label: labels[option] ?? option,
				value: option,
			}))}
			value={value}
		/>
	);
}

/** One menu, with its name above it in the drawer. */
function Choice({
	children,
	inDrawer,
	label,
}: {
	children: ReactNode;
	inDrawer: boolean;
	label: string;
}) {
	return (
		<div className={inDrawer ? undefined : "min-w-36 max-w-60 flex-1"}>
			<FilterField label={label} show={inDrawer}>
				{children}
			</FilterField>
		</div>
	);
}

/** A picked value the list no longer has stays in its menu. */
function withPicked({ facets, value }: ListFilter): readonly FilterValue[] {
	return !value || facets.some((facet) => facet.value === value)
		? facets
		: [{ value }, ...facets];
}

export function ListControls({
	extra,
	filters,
	inDrawer = false,
	pills = [],
	sort,
}: ListChoices & { inDrawer?: boolean }) {
	return (
		<>
			{sort ? (
				<Choice inDrawer={inDrawer} label="Sort">
					<SortSelect {...sort} />
				</Choice>
			) : null}
			{filters.map((filter) => (
				<Choice inDrawer={inDrawer} key={filter.label} label={filter.label}>
					<FacetSelect {...filter} facets={withPicked(filter)} />
				</Choice>
			))}
			{pills.length > 0 ? (
				<div className="flex flex-wrap items-center gap-2">
					{pills.map((pill) => (
						<FilterPill
							className={cn("shrink-0 text-xs", inDrawer && "h-10 px-4")}
							key={pill.label}
							on={pill.on}
							onChange={pill.onChange}
						>
							{pill.label}
						</FilterPill>
					))}
				</div>
			) : null}
			{extra?.(inDrawer)}
		</>
	);
}
