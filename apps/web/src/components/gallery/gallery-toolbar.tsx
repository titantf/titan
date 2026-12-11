"use client";

import { Button } from "@hype/ui/components/button";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { cn } from "@hype/ui/lib/utils";
import { ShuffleIcon } from "lucide-react";

import { formatNumber } from "@/lib/format";

import type { GalleryOrder } from "./types";

const ORDERS: { label: string; value: GalleryOrder }[] = [
	{ label: "Newest", value: "newest" },
	{ label: "Oldest", value: "oldest" },
	{ label: "Shuffle", value: "shuffle" },
];

const isOrder = (value: unknown): value is GalleryOrder =>
	ORDERS.some((o) => o.value === value);

const CHIP =
	"inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 font-medium text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring";

/**
 * The bar that stays at the top of a wall: the years as a filter (with how
 * many pictures each holds) and the order. "Shuffle" is the old sites'
 * random wall; the button next to it deals a new one.
 */
export function GalleryToolbar({
	years,
	total,
	year,
	order,
	onYearChange,
	onOrderChange,
	onReshuffle,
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
}) {
	const list = Object.entries(years).sort(([a], [b]) => b.localeCompare(a));
	return (
		<div className="bg-background sticky top-0 z-20 -mx-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-4 py-2.5 md:-mx-6 md:px-6">
			{list.length > 1 ? (
				<fieldset className="-mx-1 flex min-w-0 gap-1.5 overflow-x-auto px-1 py-1">
					<legend className="sr-only">Year</legend>
					{[["all", total] as const, ...list].map(([value, count]) => {
						const picked = value === "all" ? year === null : year === value;
						const label = value === "all" ? "All years" : value;
						return (
							<button
								aria-pressed={picked}
								className={cn(
									CHIP,
									picked
										? "bg-brand text-brand-foreground"
										: "bg-tint hover:bg-tint-strong"
								)}
								key={value}
								onClick={() => onYearChange(value === "all" ? null : value)}
								type="button"
							>
								<span>{label}</span>
								<span className="text-xs tabular-nums opacity-70">
									{formatNumber(count)}
								</span>
							</button>
						);
					})}
				</fieldset>
			) : (
				<span />
			)}
			<div className="flex items-center gap-1.5">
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
