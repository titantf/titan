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
import { fromItemDef } from "@/components/items/preview/preview-from";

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
		<p className="mt-2 text-warning text-xs" role="status">
			{empty.map((s) => s.label).join(", ")}: {emptyPoolWarning(empty.length)}
		</p>
	);
}

function RandomHint({ slot }: { slot: LoadoutSlotView }) {
	if (isEmptyRandom(slot)) {
		return <p className="mt-1 text-warning text-xs">{EMPTY_POOL_WARNING}</p>;
	}
	const count = slot.poolSize ?? 0;
	return (
		<p className="mt-1 text-muted-foreground text-xs">
			Picks one of your {count} favourite {count === 1 ? "item" : "items"} that
			fit, again every time you connect.
		</p>
	);
}

/** What a slot shows: its item, its random roll, or the empty mark. */
export function SlotBody({
	slot,
	preview,
}: {
	slot: LoadoutSlotView;
	/** Open the item preview card from the picture. */
	preview: boolean;
}) {
	const shown = slot.random ? slot.rolled : slot.item;
	if (shown) {
		return (
			<ItemImage
				alt={plainText(shown.name)}
				item={shown}
				preview={preview ? fromItemDef(shown) : null}
				src={shown.image}
			/>
		);
	}
	if (isEmptyRandom(slot)) {
		return <TriangleAlertIcon className="size-6 text-warning" />;
	}
	if (slot.random) {
		return <ShuffleIcon className="size-6 text-muted-foreground" />;
	}
	return <PlusIcon className="size-5 text-muted-foreground" />;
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
	const buttonProps = {
		"aria-label": label,
		className: cn(
			"relative flex size-20 items-center justify-center p-1.5",
			shown
				? "item-frame overflow-hidden"
				: "rounded-[13px] border-2 border-dashed hover:bg-muted",
			!shown &&
				(isEmptyRandom(slot)
					? "border-warning/70 bg-warning/5"
					: "border-border")
		),
		onClick,
		...(shown ? itemFrame(shown.quality) : {}),
	};
	// A fixed item opens the item preview card from its picture; random and
	// empty slots keep the tooltip that explains them.
	const ownCard = Boolean(shown && !slot.random);
	return (
		<div className="flex w-20 flex-col items-center gap-1">
			{ownCard ? (
				<button {...buttonProps} type="button">
					<SlotBody preview slot={slot} />
				</button>
			) : (
				<Tooltip>
					<TooltipTrigger render={<button {...buttonProps} type="button" />}>
						<SlotBody preview={false} slot={slot} />
						{slot.random && shown ? (
							<span className="absolute top-1 right-1 rounded-full bg-background/90 p-0.5 shadow-sm">
								<ShuffleIcon aria-hidden className="size-3" />
							</span>
						) : null}
					</TooltipTrigger>
					<TooltipContent className="max-w-64">
						<p className="font-medium">{label}</p>
						{slot.random ? <RandomHint slot={slot} /> : null}
					</TooltipContent>
				</Tooltip>
			)}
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
