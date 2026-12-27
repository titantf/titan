"use client";

import { cn } from "@hype/ui/lib/utils";
import { GripVerticalIcon } from "lucide-react";
import type { KeyboardEvent, PointerEvent } from "react";

/** A button with only an icon in a row: finger-sized on a phone. */
export const ROW_BUTTON =
	"grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:size-9";

/** The front of a sortable row: the grip, and its number to move it by place. */
export function RowPlace({
	canDrag,
	canEdit,
	name,
	onGrab,
	onPlace,
	onStep,
	place,
}: {
	/** Off while the list is filtered: the neighbours are not all there. */
	canDrag: boolean;
	canEdit: boolean;
	/** What the row is about, for its labels. */
	name: string;
	onGrab: (event: PointerEvent<HTMLElement>) => void;
	onPlace: () => void;
	onStep: (by: -1 | 1) => void;
	/** Where it is in the list, from 1. */
	place: number;
}) {
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key === "ArrowUp" || event.key === "ArrowDown") {
			event.preventDefault();
			onStep(event.key === "ArrowUp" ? -1 : 1);
		}
	};
	return (
		<>
			{canDrag ? (
				<button
					aria-label={`Move ${name}`}
					aria-roledescription="sortable"
					className={cn(
						ROW_BUTTON,
						"cursor-grab touch-none active:cursor-grabbing"
					)}
					onKeyDown={onKeyDown}
					onPointerDown={onGrab}
					type="button"
				>
					<GripVerticalIcon aria-hidden className="size-4" />
				</button>
			) : null}
			{canEdit ? (
				<button
					aria-label={`${name} is number ${place}. Move it to another place`}
					className="h-11 min-w-9 shrink-0 rounded-lg text-center text-muted-foreground text-sm tabular-nums outline-none hover:bg-tint-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:h-9"
					onClick={onPlace}
					type="button"
				>
					{place}
				</button>
			) : (
				<span className="min-w-9 shrink-0 text-center text-muted-foreground text-sm tabular-nums">
					{place}
				</span>
			)}
		</>
	);
}

/** Where a dragged row lands. */
export function DropLine({ top }: { top: number }) {
	return (
		<li
			aria-hidden="true"
			className="pointer-events-none absolute inset-x-2 z-20 h-0.5 -translate-y-1/2 rounded-full bg-brand"
			style={{ top }}
		/>
	);
}
