"use client";

import { Button } from "@hype/ui/components/button";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
} from "@hype/ui/components/sheet";

import { countLabel } from "@/lib/format";

import { isFiltered } from "./filters";
import type { FilterControlsProps } from "./market-filters";
import { FilterControls } from "./market-filters";

/**
 * The filters in a sheet from the bottom of a phone. A chunk of its own:
 * market-grid.tsx loads it the first time the sheet opens.
 */
export function FilterSheet({
	open,
	onOpenChange,
	controls,
	total,
	onClear,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	controls: FilterControlsProps;
	/** Items that match now; undefined while the answer is on the way. */
	total: number | undefined;
	onClear: () => void;
}) {
	return (
		<Sheet onOpenChange={onOpenChange} open={open}>
			{/* The shared sheet draws a border around its card: not here. It is
			    half the screen; the filters scroll between the pinned header and
			    buttons. */}
			<SheetContent className="border-0" side="bottom">
				<SheetHeader>
					<SheetTitle>Filters</SheetTitle>
					<SheetDescription>Every change is applied at once.</SheetDescription>
				</SheetHeader>
				<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4">
					<FilterControls {...controls} stack />
				</div>
				<SheetFooter className="flex-row">
					<Button
						className="flex-1"
						disabled={!isFiltered(controls.filters)}
						onClick={onClear}
						variant="outline"
					>
						Clear filters
					</Button>
					<Button className="flex-1" onClick={() => onOpenChange(false)}>
						{total === undefined
							? "Show items"
							: `Show ${countLabel(total, "item")}`}
					</Button>
				</SheetFooter>
			</SheetContent>
		</Sheet>
	);
}
