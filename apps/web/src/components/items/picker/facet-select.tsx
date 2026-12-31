"use client";

import { OptionSign } from "@hype/ui/components/option-row";
import type { ReactNode } from "react";

import { OnDemandSelect } from "@/components/core/on-demand-select";
import { FilterChip } from "@/components/site/filter-chip";
import { formatNumber } from "@/lib/format";

import type { FilterValue } from "./model";

// The filter controls of every list of items: the item picker (#937) and the
// inventory (#1547) use these same ones.

const ANY = "any";

/** One of the values the items have, each with how many items have it. */
export function FacetSelect({
	label,
	anyLabel,
	facets,
	value,
	onChange,
	display = (v) => v,
	colorOf,
}: {
	/** The colour of a value, for its dot (a rarity); null is a soft grey
	 * dot, as "All rarities" has it. */
	colorOf?: (value: string) => string | null;
	/** The name players read for a stored value (item types were renamed). */
	display?: (value: string) => string;
	label: string;
	anyLabel: string;
	facets: readonly FilterValue[];
	value: string;
	onChange: (value: string) => void;
}) {
	const dot = (color: string | null) =>
		colorOf ? <OptionSign mark={{ color }} /> : null;
	const shown = value ? display(value) : anyLabel;
	return (
		<OnDemandSelect
			aria-label={label}
			className="w-full min-w-0"
			face={
				<>
					{dot(value ? (colorOf?.(value) ?? null) : null)}
					<span className="truncate">{shown}</span>
				</>
			}
			onChange={(next) => onChange(next === ANY ? "" : next)}
			rows={[
				{
					content: (
						<>
							{dot(null)}
							{anyLabel}
						</>
					),
					label: anyLabel,
					value: ANY,
				},
				...facets.map((f) => ({
					content: (
						<>
							{dot(colorOf?.(f.value) ?? null)}
							{display(f.value)}
							{f.count === undefined ? null : (
								<span className="ml-auto pl-3 text-muted-foreground tabular-nums">
									{formatNumber(f.count)}
								</span>
							)}
						</>
					),
					label: display(f.value),
					value: f.value,
				})),
			]}
			value={value || ANY}
		/>
	);
}

/** A filter, with its name above it in the phone drawer. */
export function FilterField({
	children,
	label,
	show,
}: {
	children: ReactNode;
	label: string;
	show: boolean;
}) {
	if (!show) {
		return children;
	}
	return (
		<div className="flex flex-col gap-1.5">
			<span className="font-medium text-muted-foreground text-xs">{label}</span>
			{children}
		</div>
	);
}

/** A filter that is on or off ("Tradable only"). */
export function FilterPill({
	children,
	className,
	on,
	onChange,
	size = "sm",
}: {
	children: ReactNode;
	className?: string;
	on: boolean;
	onChange: (on: boolean) => void;
	/** "default" is as high as the menus of a filter bar. */
	size?: "default" | "sm";
}) {
	return (
		<FilterChip
			className={className}
			onClick={() => onChange(!on)}
			pressed={on}
			size={size}
		>
			{children}
		</FilterChip>
	);
}
