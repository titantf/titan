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
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { type ReactNode, useRef } from "react";

/**
 * A phone on its side: the sheet is about 180px, so its title stands beside
 * the X and its text is for screen readers only. The first filter then shows
 * above the buttons.
 */
const LOW = {
	sheet: "[@media(max-height:500px)]:gap-2",
	header: "[@media(max-height:500px)]:py-0",
	text: "[@media(max-height:500px)]:sr-only",
};

/**
 * The filters of a list in a sheet from the bottom of a phone, at most half
 * the screen: the title and the two buttons stay put and the filters scroll
 * between them. Every change is applied at once (the list's own URL state),
 * so the sheet only closes; `showLabel` says how much matches now.
 */
export function FilterSheet({
	open,
	onOpenChange,
	children,
	canClear,
	onClear,
	showLabel,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** The same filter controls the page shows in place on a computer. */
	children: ReactNode;
	canClear: boolean;
	onClear: () => void;
	/** The close button, e.g. "Show 12 items". */
	showLabel: string;
}) {
	const popupRef = useRef<HTMLDivElement>(null);
	return (
		<Sheet onOpenChange={onOpenChange} open={open}>
			<SheetContent
				className={`outline-none ${LOW.sheet}`}
				// The sheet takes the focus, not its first filter: on a phone on its
				// side that scrolled the title and the X out of view.
				initialFocus={popupRef}
				ref={popupRef}
				side="bottom"
			>
				<SheetHeader className={LOW.header}>
					<SheetTitle>Filters</SheetTitle>
					<SheetDescription className={LOW.text}>
						Every change is applied at once.
					</SheetDescription>
				</SheetHeader>
				<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4">
					{children}
				</div>
				<SheetFooter className="flex-row">
					<Button
						className="flex-1"
						disabled={!canClear}
						onClick={(event) => {
							keepFocusNear(event);
							onClear();
						}}
						variant="outline"
					>
						Clear filters
					</Button>
					<Button className="flex-1" onClick={() => onOpenChange(false)}>
						{showLabel}
					</Button>
				</SheetFooter>
			</SheetContent>
		</Sheet>
	);
}
