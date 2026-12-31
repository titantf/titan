"use client";

import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import { Command } from "@hype/ui/components/command";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { StillBadges } from "@/components/badges/badge-trigger";

const isTouch = () => window.matchMedia("(pointer: coarse)").matches;

/**
 * Where a search opens, the site's and the staff console's alike (#1126): a
 * dialog on a computer, a sheet of half the screen on a phone, with the box
 * on top and the list scrolling inside. Its children are cmdk's own parts
 * (input, list). Load it on demand: it brings cmdk. A badge in a row is only
 * a picture: Tab goes past the rows, and a press opens the row.
 */
export function SearchDialog({
	children,
	description,
	filter = true,
	onOpenChange,
	onSelectedChange,
	open,
	selected,
	title,
}: {
	children: ReactNode;
	description: string;
	/** Off when the list only holds what already matches. */
	filter?: boolean;
	onOpenChange: (open: boolean) => void;
	/** Told the row the arrow keys or the pointer moved to. */
	onSelectedChange?: (value: string) => void;
	open: boolean;
	/** The highlighted row, where the list's owner says which. */
	selected?: string;
	title: string;
}) {
	const phone = useIsMobile();
	// The first open is also the first render (the search is fetched on that
	// click or shortcut), and a dialog that starts open does not animate. So
	// it starts closed and opens one render later, like every later time.
	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);
	const shown = open && mounted;
	const box = useRef<HTMLDivElement>(null);
	const rows = <StillBadges>{children}</StillBadges>;
	if (phone) {
		return (
			<BottomSheet
				// A narrow window with a keyboard: type at once, as in the dialog.
				// On a touch screen the box waits for a tap, which brings the keys.
				initialFocus={
					isTouch()
						? undefined
						: () => box.current?.querySelector("input") ?? true
				}
				onOpenChange={onOpenChange}
				open={shown}
				title={title}
			>
				<SheetBody className="flex flex-col overflow-hidden px-1 pb-2">
					<Command
						className="min-h-0 flex-1 bg-transparent **:data-[slot=command-list]:max-h-none **:data-[slot=command-list]:min-h-0 **:data-[slot=command-list]:flex-1"
						label={title}
						onValueChange={onSelectedChange}
						ref={box}
						shouldFilter={filter}
						value={selected}
					>
						{rows}
					</Command>
				</SheetBody>
			</BottomSheet>
		);
	}
	return (
		<Dialog onOpenChange={onOpenChange} open={shown}>
			<DialogContent
				className="top-1/4 translate-y-0 overflow-hidden rounded-xl! p-0 sm:max-w-xl"
				showCloseButton={false}
			>
				<DialogHeader className="sr-only">
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>{description}</DialogDescription>
				</DialogHeader>
				<Command
					label={title}
					onValueChange={onSelectedChange}
					shouldFilter={filter}
					value={selected}
				>
					{rows}
				</Command>
			</DialogContent>
		</Dialog>
	);
}
