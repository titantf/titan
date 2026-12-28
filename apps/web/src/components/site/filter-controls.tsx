"use client";

import { OptionSelect } from "@hype/ui/components/option-select";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useId } from "react";

/*
 * The parts of a filter bar, shared by the market and the campaign contracts
 * (#1686): a labelled field, a select with a count beside each value and the
 * sort select; the chip that is on or off is in filter-chip.tsx. They hold no
 * state: the page keeps the filters and says what changed.
 */

/** One value of a filter and how many rows it would show. */
export interface FilterFacet {
	count: number;
	value: string;
}

const ALL = "";

export function FilterField({
	label,
	htmlFor,
	children,
	className,
}: {
	label: string;
	htmlFor?: string;
	children: ReactNode;
	className?: string;
}) {
	const id = useId();
	return (
		<div
			className={cn("min-w-0 space-y-1", className)}
			{...(htmlFor ? null : { "aria-labelledby": id, role: "group" })}
		>
			{htmlFor ? (
				<label
					className="block text-muted-foreground text-xs"
					htmlFor={htmlFor}
				>
					{label}
				</label>
			) : (
				<p className="text-muted-foreground text-xs" id={id}>
					{label}
				</p>
			)}
			{children}
		</div>
	);
}

/** The facet list plus the chosen value, should the list no longer have it. */
function optionsOf(facets: readonly FilterFacet[] | undefined, chosen: string) {
	const list = facets ?? [];
	return chosen && !list.some((f) => f.value === chosen)
		? [{ count: 0, value: chosen }, ...list]
		: list;
}

export function FacetSelect({
	id,
	all,
	facets,
	value,
	onChange,
	name = (v) => v,
}: {
	id: string;
	/** "All types". */
	all: string;
	facets: readonly FilterFacet[] | undefined;
	value: string;
	onChange: (value: string) => void;
	/** What a value reads as (an item type's player-facing name). */
	name?: (value: string) => string;
}) {
	return (
		<OptionSelect
			id={id}
			onValueChange={onChange}
			options={[
				{ label: all, value: ALL },
				...optionsOf(facets, value).map((facet) => ({
					label: `${name(facet.value)} (${facet.count})`,
					value: facet.value,
				})),
			]}
			value={value}
		/>
	);
}

/** The order of a list. */
export function SortSelect<T extends string>({
	label,
	labels,
	sorts,
	sort,
	onChange,
	className,
}: {
	/** For screen readers: "Sort the items". */
	label: string;
	labels: Readonly<Record<T, string>>;
	sorts: readonly T[];
	sort: T;
	onChange: (sort: T) => void;
	className?: string;
}) {
	return (
		<OptionSelect<T>
			aria-label={label}
			className={className}
			onValueChange={onChange}
			options={sorts.map((value) => ({ label: labels[value], value }))}
			value={sort}
		/>
	);
}
