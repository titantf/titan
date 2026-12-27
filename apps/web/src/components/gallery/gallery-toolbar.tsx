"use client";

import { Button } from "@hype/ui/components/button";
import { ListReset } from "@hype/ui/components/list-reset";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { cn } from "@hype/ui/lib/utils";
import { ShuffleIcon } from "lucide-react";

import { FilterChip } from "@/components/site/filter-chip";
import { PhoneFilters } from "@/components/site/phone-filters";

import type { GalleryOrder } from "./types";

const ORDERS: { label: string; value: GalleryOrder }[] = [
	{ label: "Newest", value: "newest" },
	{ label: "Oldest", value: "oldest" },
	{ label: "Shuffle", value: "shuffle" },
];

const isOrder = (value: unknown): value is GalleryOrder =>
	ORDERS.some((o) => o.value === value);

/** "All years" and each year with how many pictures it holds. */
function YearChips({
	list,
	total,
	year,
	onYearChange,
	className,
}: {
	list: [string, number][];
	total: number;
	year: string | null;
	onYearChange: (year: string | null) => void;
	className?: string;
}) {
	return (
		<fieldset className={cn("flex min-w-0 gap-1.5", className)}>
			<legend className="sr-only">Year</legend>
			{[["all", total] as const, ...list].map(([value, count]) => {
				const picked = value === "all" ? year === null : year === value;
				return (
					<FilterChip
						count={count}
						key={value}
						onClick={() => onYearChange(value === "all" ? null : value)}
						pressed={picked}
					>
						{value === "all" ? "All years" : String(value)}
					</FilterChip>
				);
			})}
		</fieldset>
	);
}

/**
 * The bar that stays at the top of a wall: the years as a filter (with how
 * many pictures each holds) and the order. "Shuffle" is the old sites'
 * random wall; the button next to it deals a new one. On a phone the years
 * open from a Filters button in the shared sheet from the bottom.
 */
export function GalleryToolbar({
	years,
	total,
	year,
	order,
	onYearChange,
	onOrderChange,
	onReshuffle,
	changed,
	onReset,
}: {
	/** Pictures per year, e.g. { "2021": 1574 }. One year or none hides the filter. */
	years: Record<string, number>;
	total: number;
	/** The picked year, or null for all. */
	year: string | null;
	order: GalleryOrder;
	onYearChange: (year: string | null) => void;
	onOrderChange: (order: GalleryOrder) => void;
	onReshuffle: () => void;
	/** The year or the order is not the wall's own. */
	changed: boolean;
	onReset: () => void;
}) {
	const list = Object.entries(years).sort(([a], [b]) => b.localeCompare(a));
	return (
		<div className="page-bleed sticky top-0 z-20 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b bg-background py-2.5 md:[--page-gutter:1.5rem]">
			{list.length > 1 ? (
				<>
					<PhoneFilters
						active={year === null ? 0 : 1}
						onClear={() => onYearChange(null)}
						showLabel="Show pictures"
					>
						<YearChips
							className="flex-wrap"
							list={list}
							onYearChange={onYearChange}
							total={total}
							year={year}
						/>
					</PhoneFilters>
					<YearChips
						className="-mx-1 hidden overflow-x-auto px-1 py-1 md:flex"
						list={list}
						onYearChange={onYearChange}
						total={total}
						year={year}
					/>
				</>
			) : (
				<span />
			)}
			<div className="flex items-center gap-1.5">
				<ListReset changed={changed} onReset={onReset} />
				<ToggleGroup
					aria-label="Order"
					onValueChange={(value) => {
						if (isOrder(value[0])) {
							onOrderChange(value[0]);
						}
					}}
					size="sm"
					value={[order]}
					variant="outline"
				>
					{ORDERS.map((o) => (
						<ToggleGroupItem
							className="aria-pressed:bg-brand aria-pressed:text-brand-foreground aria-pressed:hover:bg-brand"
							key={o.value}
							value={o.value}
						>
							{o.label}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
				{order === "shuffle" ? (
					<Button
						aria-label="Shuffle again"
						onClick={onReshuffle}
						size="icon-sm"
						title="Shuffle again"
						variant="outline"
					>
						<ShuffleIcon />
					</Button>
				) : null}
			</div>
		</div>
	);
}
