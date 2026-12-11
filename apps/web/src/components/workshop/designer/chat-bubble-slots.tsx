"use client";

/**
 * The Chat Bubble loadout on the site: eight quick slots as one numbered
 * list, because the number is the key a player presses in game (`!cb`, then
 * the number, or `sm_cb <n>` from a bind). Each row: the number, the bubble
 * itself (`ChatBubbleMark`), then Change and Remove. Drag a row to reorder;
 * on a phone (or from the keyboard) the up and down buttons do the same.
 *
 * Presentational only: the page owns the slots and saves them. Fills only, no
 * borders between rows; the numbers are in the display face.
 */
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ArrowDownIcon, ArrowUpIcon, GripVerticalIcon } from "lucide-react";
import { useCallback, useState } from "react";

import { ChatBubbleMark } from "./chat-bubble-scene";

export const CHAT_BUBBLE_SLOTS = 8;

export interface ChatBubbleSlot {
	/** Inventory item id of the equipped bubble. */
	itemId: string;
	phrase: string;
}

export function ChatBubbleSlots({
	slots,
	onPick,
	onRemove,
	onMove,
	disabled = false,
}: {
	/** Exactly eight entries, index 0 is key 1; null is an empty slot. */
	slots: (ChatBubbleSlot | null)[];
	/** Open the picker for this slot (Change, or Pick a bubble when empty). */
	onPick: (index: number) => void;
	onRemove: (index: number) => void;
	/** Move the bubble in `from` to `to`; the page swaps or shifts and saves. */
	onMove: (from: number, to: number) => void;
	disabled?: boolean;
}) {
	const [dragFrom, setDragFrom] = useState<number | null>(null);
	const [dragOver, setDragOver] = useState<number | null>(null);
	const rows = Array.from(
		{ length: CHAT_BUBBLE_SLOTS },
		(_, i) => slots[i] ?? null
	);
	// Dragging is a mouse extra (the up and down buttons are the keyboard way),
	// so one set of listeners on the list finds the row by its data-slot.
	const dragRows = useCallback(
		(list: HTMLOListElement | null) => {
			if (!list) {
				return;
			}
			const rowOf = (event: DragEvent): number | null => {
				const row =
					event.target instanceof Element
						? event.target.closest<HTMLElement>("[data-slot]")
						: null;
				return row ? Number(row.dataset.slot) : null;
			};
			const end = () => {
				setDragFrom(null);
				setDragOver(null);
			};
			const start = (event: DragEvent) => {
				if (event.dataTransfer) {
					event.dataTransfer.effectAllowed = "move";
				}
				setDragFrom(rowOf(event));
			};
			const over = (event: DragEvent) => {
				const at = rowOf(event);
				if (dragFrom === null || at === null) {
					return;
				}
				event.preventDefault();
				setDragOver(at);
			};
			const drop = (event: DragEvent) => {
				const at = rowOf(event);
				if (at === null) {
					return;
				}
				event.preventDefault();
				if (dragFrom !== null && dragFrom !== at) {
					onMove(dragFrom, at);
				}
				end();
			};
			list.addEventListener("dragstart", start);
			list.addEventListener("dragend", end);
			list.addEventListener("dragover", over);
			list.addEventListener("drop", drop);
			return () => {
				list.removeEventListener("dragstart", start);
				list.removeEventListener("dragend", end);
				list.removeEventListener("dragover", over);
				list.removeEventListener("drop", drop);
			};
		},
		[dragFrom, onMove]
	);

	return (
		<section aria-label="Chat bubble quick slots" className="space-y-2">
			<p className="text-muted-foreground text-sm">
				In game: type <span className="font-semibold text-foreground">!cb</span>
				, then the number.
			</p>
			<ol className="space-y-1.5" ref={dragRows}>
				{rows.map((slot, i) => {
					const key = i + 1;
					return (
						<li
							className={cn(
								// On a phone the buttons wrap under the bubble.
								"flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-tint py-2 pr-2 pl-3 transition-colors",
								dragOver === i && dragFrom !== i && "bg-tint-strong",
								dragFrom === i && "opacity-60"
							)}
							data-slot={i}
							draggable={Boolean(slot) && !disabled}
							key={key}
						>
							<span
								aria-hidden="true"
								className={cn(
									"hidden text-muted-foreground sm:block",
									slot ? "cursor-grab" : "invisible"
								)}
							>
								<GripVerticalIcon className="size-4" />
							</span>
							<span className="w-6 shrink-0 text-center font-display font-extrabold text-xl tabular-nums">
								{key}
							</span>
							<div className="min-w-[8rem] flex-1">
								{slot ? (
									<ChatBubbleMark
										className="text-[13px]"
										phrase={slot.phrase}
									/>
								) : (
									<span className="text-muted-foreground text-sm">Empty</span>
								)}
							</div>
							<div className="ml-auto flex shrink-0 items-center gap-1">
								{slot ? (
									<>
										<Button
											aria-label={`Move slot ${key} up`}
											disabled={disabled || i === 0}
											onClick={() => onMove(i, i - 1)}
											size="icon-sm"
											variant="ghost"
										>
											<ArrowUpIcon />
										</Button>
										<Button
											aria-label={`Move slot ${key} down`}
											disabled={disabled || i === CHAT_BUBBLE_SLOTS - 1}
											onClick={() => onMove(i, i + 1)}
											size="icon-sm"
											variant="ghost"
										>
											<ArrowDownIcon />
										</Button>
										<Button
											disabled={disabled}
											onClick={() => onPick(i)}
											size="sm"
											variant="secondary"
										>
											Change
										</Button>
										<Button
											disabled={disabled}
											onClick={() => onRemove(i)}
											size="sm"
											variant="ghost"
										>
											Remove
										</Button>
									</>
								) : (
									<Button
										disabled={disabled}
										onClick={() => onPick(i)}
										size="sm"
										variant="secondary"
									>
										Pick a bubble
									</Button>
								)}
							</div>
						</li>
					);
				})}
			</ol>
		</section>
	);
}
