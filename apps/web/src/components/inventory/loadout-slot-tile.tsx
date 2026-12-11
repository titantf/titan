"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import { PlusIcon, ShuffleIcon, TriangleAlertIcon } from "lucide-react";

import { itemFrame } from "@/components/items/item-image";

import { ItemImage } from "./item-tile";
import type { LoadoutSlotView } from "./types";

/** Shown wherever random slots have no favourite to pick from. */
export const emptyPoolWarning = (slots = 1) =>
	`No favourite items fit ${slots === 1 ? "this slot" : "these slots"}, favourite some first.`;
export const EMPTY_POOL_WARNING = emptyPoolWarning();

/** A random slot that stays empty in game (nothing it could roll). */
export const isEmptyRandom = (slot: LoadoutSlotView) =>
	slot.random && slot.poolSize === 0;

/** Accessible name and tooltip title of a slot tile. */
export function slotText(slot: LoadoutSlotView): string {
	if (slot.random) {
		const rolled = slot.rolled
			? `${slot.rolled.quality} ${plainText(slot.rolled.name)}`
			: "nothing yet";
		return `${slot.label}: Random Item (now ${rolled})`;
	}
	if (slot.item) {
		return `${slot.label}: ${slot.item.quality} ${plainText(slot.item.name)}`;
	}
	return `${slot.label} (empty)`;
}

/** One line under a group naming its random slots that cannot roll anything. */
export function EmptyPoolNote({ slots }: { slots: LoadoutSlotView[] }) {
	const empty = slots.filter(isEmptyRandom);
	if (empty.length === 0) {
		return null;
	}
	return (
		<p className="text-warning mt-2 text-xs" role="status">
			{empty.map((s) => s.label).join(", ")}: {emptyPoolWarning(empty.length)}
		</p>
	);
}

function RandomHint({ slot }: { slot: LoadoutSlotView }) {
	if (isEmptyRandom(slot)) {
		return <p className="text-warning mt-1 text-xs">{EMPTY_POOL_WARNING}</p>;
	}
	const count = slot.poolSize ?? 0;
	return (
		<p className="text-muted-foreground mt-1 text-xs">
			Picks one of your {count} favourite {count === 1 ? "item" : "items"} that
			fit, again every time you connect.
		</p>
	);
}

function SlotBody({ slot }: { slot: LoadoutSlotView }) {
	const shown = slot.random ? slot.rolled : slot.item;
	if (shown) {
		return (
			<ItemImage alt={plainText(shown.name)} item={shown} src={shown.image} />
		);
	}
	if (isEmptyRandom(slot)) {
		return <TriangleAlertIcon className="text-warning size-6" />;
	}
	if (slot.random) {
		return <ShuffleIcon className="text-muted-foreground size-6" />;
	}
	return <PlusIcon className="text-muted-foreground size-5" />;
}

/** One in-game loadout slot: its item, its current random roll, or empty. */
export function SlotTile({
	slot,
	onClick,
}: {
	slot: LoadoutSlotView;
	onClick: () => void;
}) {
	const shown = slot.random ? slot.rolled : slot.item;
	const label = slotText(slot);
	return (
		<div className="flex w-20 flex-col items-center gap-1">
			<Tooltip>
				<TooltipTrigger
					render={
						<button
							aria-label={label}
							className={cn(
								"relative flex size-20 items-center justify-center p-1.5",
								shown
									? "item-frame overflow-hidden"
									: "hover:bg-muted rounded-[13px] border-2 border-dashed",
								!shown &&
									(isEmptyRandom(slot)
										? "border-warning/70 bg-warning/5"
										: "border-border")
							)}
							onClick={onClick}
							type="button"
							{...(shown ? itemFrame(shown.quality) : {})}
						/>
					}
				>
					<SlotBody slot={slot} />
					{slot.random && shown ? (
						<span className="bg-background/90 absolute top-1 right-1 rounded-full p-0.5 shadow-sm">
							<ShuffleIcon aria-hidden className="size-3" />
						</span>
					) : null}
				</TooltipTrigger>
				<TooltipContent className="max-w-64">
					<p className="font-medium">{label}</p>
					{slot.random ? <RandomHint slot={slot} /> : null}
					{!slot.random && slot.item?.description ? (
						<p className="text-muted-foreground mt-1 text-xs whitespace-pre-line">
							{slot.item.description}
						</p>
					) : null}
				</TooltipContent>
			</Tooltip>
			<span
				className={cn(
					"w-full truncate text-center text-[11px]",
					isEmptyRandom(slot) ? "text-warning" : "text-muted-foreground"
				)}
			>
				{slot.label}
			</span>
		</div>
	);
}
