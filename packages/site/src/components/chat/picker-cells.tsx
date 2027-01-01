"use client";

import { cn } from "@hype/ui/lib/utils";
import { type KeyboardEvent, memo, type ReactNode } from "react";

import { EMOJI_FONT } from "@/components/social/reactions/reaction-glyph";
import { gifTowards } from "@/lib/gif-grid";

/** One button of the picker: an emote or an emoji. */
export interface Cell {
	key: string;
	/** What it shows; the emoji itself is its key. */
	picture?: ReactNode;
	/** Its name, for a screen reader and the pointer. */
	title: string;
}

/** The whole picker, and where the arrow keys stay. */
export const PICKER = "[data-emote-picker]";
const CELL = "[data-cell]";
/** More cells than two rows of the widest drawer. */
const NEAR = 60;

/** The first emote or emoji the picker around `from` shows. */
export const firstCell = (from: Element): HTMLElement | null =>
	from.closest(PICKER)?.querySelector<HTMLElement>(CELL) ?? null;

/** The arrow keys go from button to button, up from the first row to the search. */
export function onCellKey(event: KeyboardEvent<HTMLButtonElement>) {
	if (!event.key.startsWith("Arrow")) {
		return;
	}
	const cell = event.currentTarget;
	const picker = cell.closest(PICKER);
	const all = [...(picker?.querySelectorAll<HTMLElement>(CELL) ?? [])];
	const at = all.indexOf(cell);
	const from = Math.max(0, at - NEAR);
	const near = all.slice(from, at + NEAR);
	const to = gifTowards(
		event.key,
		at - from,
		near.map((box) => box.getBoundingClientRect())
	);
	event.preventDefault();
	event.stopPropagation();
	if (to !== null) {
		near[to]?.focus();
	} else if (event.key === "ArrowUp") {
		picker?.querySelector("input")?.focus();
	}
}

/** Columns of the popover; the drawer has as many as fit. */
const COLUMNS = 9;
const CELL_PX = { popover: 36, sheet: 44 };
const HEADING_PX = 24;

function Cells({
	cells,
	onPick,
	roomy,
	title,
}: {
	cells: readonly Cell[];
	onPick: (key: string) => void;
	/** Finger-sized, in the drawer. */
	roomy: boolean;
	title: string;
}) {
	if (cells.length === 0) {
		return null;
	}
	const rows = Math.ceil(cells.length / COLUMNS);
	const height = HEADING_PX + rows * (roomy ? CELL_PX.sheet : CELL_PX.popover);
	return (
		<section
			aria-label={title}
			className="pb-2 [content-visibility:auto]"
			data-group={title}
			style={{ containIntrinsicBlockSize: `auto ${height}px` }}
		>
			<p className="flex h-6 items-center font-medium text-muted-foreground text-xs">
				{title}
			</p>
			<div
				className={cn(
					"grid",
					roomy
						? "grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))]"
						: "grid-cols-9"
				)}
			>
				{cells.map((cell, index) => (
					<button
						aria-label={cell.title}
						className={cn(
							EMOJI_FONT,
							"flex items-center justify-center rounded-md leading-none outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset active:bg-tint-strong",
							roomy ? "h-11 text-[1.75rem]" : "h-9 text-2xl"
						)}
						data-cell=""
						key={cell.key}
						onClick={() => onPick(cell.key)}
						onKeyDown={onCellKey}
						tabIndex={index === 0 ? 0 : -1}
						title={cell.title}
						type="button"
					>
						{cell.picture ?? cell.key}
					</button>
				))}
			</div>
		</section>
	);
}

/**
 * A heading and its emotes or emoji. Out of sight it is not drawn, only its
 * height is kept: the standard emoji are 1,870 buttons. The Tab key goes from
 * group to group, the arrow keys move inside.
 */
export const CellGroup = memo(Cells);
