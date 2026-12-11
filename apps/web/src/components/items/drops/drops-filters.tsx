"use client";

import { NOTABLE_MIN_QUALITY } from "@hype/contracts/item-history-limits";
import { NativeSelect } from "@hype/ui/components/native-select";
import { cn } from "@hype/ui/lib/utils";
import { useId } from "react";

import { normalizeQuality } from "@/lib/items";
import type { DropFilters } from "./drop-text";
import { HOW_CHIPS, QUALITY_OPTIONS } from "./drop-text";

/**
 * The filters of the list: the kind of drop as chips, and the lowest quality
 * to show. Without a quality the feed lists notable rows only. The page
 * keeps the state in the URL (`/drops?how=unbox&quality=Rare`), so a view
 * can be shared.
 */
export function DropsFilters({
	filters,
	onFilters,
}: {
	filters: DropFilters;
	onFilters: (next: DropFilters) => void;
}) {
	const qualityId = `${useId()}-quality`;
	return (
		<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
			<fieldset className="flex min-w-0 flex-wrap gap-1.5">
				<legend className="sr-only">Kind of drop</legend>
				{HOW_CHIPS.map((chip) => {
					const active = filters.how === chip.value;
					return (
						<button
							aria-pressed={active}
							className={cn(
								"rounded-full px-3.5 py-1.5 font-semibold text-sm transition-colors focus-visible:ring-3 focus-visible:ring-ring",
								active
									? "bg-foreground text-background"
									: "bg-tint text-foreground hover:bg-tint-strong"
							)}
							key={chip.label}
							onClick={() => onFilters({ ...filters, how: chip.value })}
							type="button"
						>
							{chip.label}
						</button>
					);
				})}
			</fieldset>
			<div className="flex min-w-0 items-center gap-2">
				<label
					className="shrink-0 text-muted-foreground text-sm"
					htmlFor={qualityId}
				>
					Show
				</label>
				<NativeSelect
					id={qualityId}
					onChange={(e) =>
						onFilters({
							...filters,
							quality: normalizeQuality(e.target.value),
						})
					}
					value={filters.quality ?? ""}
				>
					<option value="">
						Notable: {NOTABLE_MIN_QUALITY} and better, every unbox
					</option>
					{QUALITY_OPTIONS.map((quality, rank) => (
						<option key={quality} value={quality}>
							{rank === 0 ? "Everything" : `${quality} and better`}
						</option>
					))}
				</NativeSelect>
			</div>
		</div>
	);
}
