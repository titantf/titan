"use client";

import type { BrowseFacet, BrowsePage } from "@hype/contracts/market-browse";
import type { BrowseSort } from "@hype/contracts/market-browse-limits";
import {
	BROWSE_MODES,
	BROWSE_SORTS,
} from "@hype/contracts/market-browse-limits";
import { Input } from "@hype/ui/components/input";
import { NativeSelect } from "@hype/ui/components/native-select";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { useId, useState } from "react";

import { isSubmitEnter } from "@/lib/keys";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import type { MarketFilters } from "./filters";
import { MODE_LABELS, priceCents, SORT_LABELS } from "./filters";

export interface FilterControlsProps {
	/** Types and qualities on the market now; undefined while the list loads. */
	facets: BrowsePage["facets"] | undefined;
	filters: MarketFilters;
	/** A filter changed. The caller goes back to page 1. */
	onChange: (patch: Partial<MarketFilters>) => void;
	signedIn: boolean;
}

const ALL = "";

function Field({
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
	return (
		<div className={cn("min-w-0 space-y-1", className)}>
			{htmlFor ? (
				<label
					className="text-muted-foreground block text-xs"
					htmlFor={htmlFor}
				>
					{label}
				</label>
			) : (
				<p className="text-muted-foreground text-xs">{label}</p>
			)}
			{children}
		</div>
	);
}

/** The facet list plus the chosen value, should the market no longer have it. */
function optionsOf(facets: BrowseFacet[] | undefined, chosen: string) {
	const list = facets ?? [];
	return chosen && !list.some((f) => f.value === chosen)
		? [{ count: 0, value: chosen }, ...list]
		: list;
}

function FacetSelect({
	id,
	all,
	facets,
	value,
	onChange,
}: {
	id: string;
	/** "All types". */
	all: string;
	facets: BrowseFacet[] | undefined;
	value: string;
	onChange: (value: string) => void;
}) {
	return (
		<NativeSelect
			id={id}
			onChange={(event) => onChange(event.target.value)}
			value={value}
		>
			<option value={ALL}>{all}</option>
			{optionsOf(facets, value).map((facet) => (
				<option key={facet.value} value={facet.value}>
					{facet.value} ({facet.count})
				</option>
			))}
		</NativeSelect>
	);
}

/**
 * One end of the price range, in dollars. It is applied when the field is
 * left or Enter is pressed, not on every key; text that is not an amount
 * stays in the field, marked, and is not applied.
 */
function PriceField({
	id,
	label,
	value,
	onCommit,
}: {
	id: string;
	label: string;
	value: string;
	onCommit: (value: string) => void;
}) {
	const [text, setText] = useState(value);
	// The filter changed from outside (Back, "Clear filters"): follow it.
	const [seen, setSeen] = useState(value);
	if (seen !== value) {
		setSeen(value);
		setText(value);
	}
	const invalid = text.trim() !== "" && priceCents(text) === undefined;
	const commit = () => {
		const next = text.trim();
		if (!invalid && next !== value) {
			onCommit(next);
		}
	};
	return (
		<Input
			aria-invalid={invalid || undefined}
			aria-label={label}
			className="w-full"
			id={id}
			inputMode="decimal"
			onBlur={commit}
			onChange={(event) => setText(event.target.value)}
			onKeyDown={(event) => {
				if (isSubmitEnter(event)) {
					commit();
				}
			}}
			placeholder={label}
			value={text}
		/>
	);
}

const CHIP =
	"inline-flex h-8 items-center rounded-full px-3 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring";
const CHIP_ON = "bg-foreground font-medium text-background";
const CHIP_OFF = "bg-tint text-foreground hover:bg-tint-strong";

function Chip({
	pressed,
	onClick,
	children,
}: {
	pressed: boolean;
	onClick: () => void;
	children: ReactNode;
}) {
	return (
		<button
			aria-pressed={pressed}
			className={cn(CHIP, pressed ? CHIP_ON : CHIP_OFF)}
			onClick={onClick}
			type="button"
		>
			{children}
		</button>
	);
}

/**
 * Every filter of the grid. `stack` lays the fields under each other (the
 * phone sheet); otherwise they sit in a row that wraps. Each change is applied
 * at once and written to the page link by the caller.
 */
export function FilterControls({
	filters,
	facets,
	signedIn,
	onChange,
	stack = false,
}: FilterControlsProps & { stack?: boolean }) {
	const id = useId();
	return (
		<div
			className={
				stack ? "grid gap-4" : "flex flex-wrap items-end gap-x-3 gap-y-3"
			}
		>
			<Field
				className={stack ? undefined : "w-44"}
				htmlFor={`${id}-type`}
				label="Type"
			>
				<FacetSelect
					all="All types"
					facets={facets?.types}
					id={`${id}-type`}
					onChange={(type) => onChange({ type })}
					value={filters.type}
				/>
			</Field>
			<Field
				className={stack ? undefined : "w-40"}
				htmlFor={`${id}-quality`}
				label="Quality"
			>
				<FacetSelect
					all="All qualities"
					facets={facets?.qualities}
					id={`${id}-quality`}
					onChange={(quality) => onChange({ quality })}
					value={filters.quality}
				/>
			</Field>
			<Field className={stack ? undefined : "w-48"} label="Lowest price, $">
				<div className="flex items-center gap-1.5">
					<PriceField
						id={`${id}-min`}
						label="From"
						onCommit={(min) => onChange({ min })}
						value={filters.min}
					/>
					<span aria-hidden="true" className="text-muted-foreground text-xs">
						to
					</span>
					<PriceField
						id={`${id}-max`}
						label="To"
						onCommit={(max) => onChange({ max })}
						value={filters.max}
					/>
				</div>
			</Field>
			<Field label="Sold for">
				<div className="flex flex-wrap gap-1.5">
					{BROWSE_MODES.map((mode) => (
						<Chip
							key={mode}
							onClick={() => onChange({ mode })}
							pressed={filters.mode === mode}
						>
							{MODE_LABELS[mode]}
						</Chip>
					))}
				</div>
			</Field>
			<Field label="For me">
				{signedIn ? (
					<div className="flex flex-wrap gap-1.5">
						<Chip
							onClick={() => onChange({ afford: !filters.afford })}
							pressed={filters.afford}
						>
							I can afford
						</Chip>
						<Chip
							onClick={() => onChange({ tradable: !filters.tradable })}
							pressed={filters.tradable}
						>
							I can trade for it
						</Chip>
					</div>
				) : (
					<p className="text-muted-foreground flex h-8 items-center text-sm">
						<a
							className="text-foreground font-medium underline-offset-4 hover:underline"
							href={steamSignInUrl("/market")}
						>
							Sign in
						</a>
						<span className="pl-1">to filter by your credits and items.</span>
					</p>
				)}
			</Field>
		</div>
	);
}

/** The order of the grid. */
export function SortSelect({
	sort,
	onChange,
	className,
}: {
	sort: BrowseSort;
	onChange: (sort: BrowseSort) => void;
	className?: string;
}) {
	return (
		<NativeSelect
			aria-label="Sort the items"
			className={className}
			onChange={(event) => onChange(event.target.value as BrowseSort)}
			value={sort}
		>
			{BROWSE_SORTS.map((value) => (
				<option key={value} value={value}>
					{SORT_LABELS[value]}
				</option>
			))}
		</NativeSelect>
	);
}
