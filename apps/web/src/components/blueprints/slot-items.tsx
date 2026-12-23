"use client";

// The player's items for the slot being filled, in the site's shared item
// picker (#937). A tap puts one copy in the slot and the workbench moves on
// to the next open slot. Copies of one item are one tile with a count.
// Items that fit but cannot go in (locked, every copy used, or another item
// than the row holds) stay listed, greyed out with the reason, and a locked
// one has the button that frees it. A phone opens the picker as a bottom
// drawer.

import { Button } from "@hype/ui/components/button";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { useState } from "react";

import {
	ItemPicker,
	ItemPickerDialog,
	type PickerItem,
} from "@/components/items/picker/item-picker";

import { fillOrder } from "./fill";
import { FreeButton, type OnFree } from "./free-lock";
import { type CopyStack, stackCopies } from "./group";
import { inputPhrase, LOCK_TEXT } from "./labels";
import { Panel } from "./panel";
import { freeableLock, lockOf, matches, type Picks, type Slot } from "./rules";
import type { OwnedItem } from "./types";

interface SlotItem extends PickerItem {
	/** The locked copy its tile frees; null when there is nothing to free. */
	free: OwnedItem | null;
	/** Copies already in a slot. */
	inUse: number;
	/** The copy a tap puts in the slot; null when it cannot go in. */
	next: OwnedItem | null;
}

const NO_PICKS: readonly string[] = [];

const ONE_ITEM_ONLY =
	"This row takes copies of one item only. Take the other out to change it.";

function stackItem(
	stack: CopyStack,
	pickedIds: ReadonlySet<string>,
	started: string | undefined
): SlotItem {
	const sample = stack.items[0] as OwnedItem;
	const next = stack.items.find((item) => !pickedIds.has(item.id)) ?? null;
	const other = Boolean(started && sample.itemId !== started);
	let blocked: string | null = null;
	if (other) {
		blocked = ONE_ITEM_ONLY;
	} else if (!next) {
		blocked = "Every copy is in a slot already.";
	}
	return {
		addedAt: sample.acquiredAt,
		blocked,
		count: stack.items.length - stack.inUse,
		free: null,
		id: stack.key,
		image: sample.image,
		inUse: stack.inUse,
		itemId: sample.itemId,
		name: sample.name,
		next: blocked ? null : next,
		quality: sample.quality,
		tradable: sample.tradable,
		type: sample.type,
	};
}

function lockedItem(item: OwnedItem, started: string | undefined): SlotItem {
	const other = Boolean(started && item.itemId !== started);
	const { why } = LOCK_TEXT[lockOf(item) ?? "uncraftable"];
	const canFree = !other && freeableLock(item) !== null;
	const reason = canFree ? `${why}.` : `${why}. This cannot be changed.`;
	return {
		addedAt: item.acquiredAt,
		blocked: other ? ONE_ITEM_ONLY : reason,
		free: canFree ? item : null,
		id: item.id,
		image: item.image,
		inUse: 0,
		itemId: item.itemId,
		name: item.name,
		next: null,
		quality: item.quality,
		tradable: item.tradable,
		type: item.type,
	};
}

/** Every item of the player that fits the slot, free stacks first. */
function slotItems(
	slot: Slot,
	inventory: OwnedItem[],
	picks: Picks
): SlotItem[] {
	const { input } = slot;
	const pickedIds = new Set(Object.values(picks).map((item) => item.id));
	// A "same item" row that already holds an item only takes more copies of it.
	const started = input.same
		? Object.entries(picks).find(
				([key, item]) => key.startsWith(`${input.id}:`) && item
			)?.[1].itemId
		: undefined;
	const fits = fillOrder(inventory).filter((item) => matches(input, item));
	const locked = inventory.filter(
		(item) => lockOf(item) && matches(input, item)
	);
	return [
		...stackCopies(fits, pickedIds).map((stack) =>
			stackItem(stack, pickedIds, started)
		),
		...locked.map((item) => lockedItem(item, started)),
	];
}

/** "2 in slots, No trade" under a tile. */
function metaOf(item: SlotItem): string | null {
	const parts = [
		item.inUse > 0 ? `${item.inUse} in slots` : "",
		item.tradable === false ? "No trade" : "",
	].filter(Boolean);
	return parts.length > 0 ? parts.join(", ") : null;
}

function NothingFits({ slot }: { slot: Slot }) {
	return (
		<p className="text-muted-foreground text-sm">
			No item of yours fits this slot. It takes {inputPhrase(slot.input, 1)}.
		</p>
	);
}

function UntradableNote({ items }: { items: SlotItem[] }) {
	return items.some((item) => !item.blocked && item.tradable === false) ? (
		<p className="text-muted-foreground text-xs">
			An item marked No trade makes the result untradable.
		</p>
	) : null;
}

/**
 * The items for the active slot. Clicking a tile puts one copy in the slot
 * (`onPick`); the workbench then moves on to the next open slot.
 */
export function SlotItems({
	slot,
	inventory,
	picks,
	onFree,
	onPick,
}: {
	/** The slot being filled, or null when every slot holds an item. */
	slot: Slot | null;
	inventory: OwnedItem[];
	picks: Picks;
	onFree: OnFree;
	onPick: (item: OwnedItem) => void;
}) {
	const mobile = useIsMobile();
	const [open, setOpen] = useState(false);
	if (!slot) {
		return (
			<Panel id="bp-picker" title="Your items">
				<p className="px-4 py-6 text-muted-foreground text-sm">
					Every slot holds an item. Click a slot on the sheet to take its item
					out and pick another.
				</p>
			</Panel>
		);
	}
	const items = slotItems(slot, inventory, picks);
	const phrase = inputPhrase(slot.input, 1);
	const common = {
		blockedAction: (item: SlotItem) =>
			item.free ? (
				<FreeButton
					className="h-auto min-h-6 w-full whitespace-normal py-1 leading-tight"
					item={item.free}
					onFree={onFree}
				/>
			) : null,
		// Same order as "fill for me": the copies it would use come first.
		defaultSort: "given" as const,
		empty: <NothingFits slot={slot} />,
		items,
		meta: metaOf,
		onToggle: (item: SlotItem) => (item.next ? onPick(item.next) : undefined),
		picked: NO_PICKS,
		toolbar: <UntradableNote items={items} />,
	};
	return (
		<Panel
			aside={`for slot ${slot.number}: ${phrase}`}
			id="bp-picker"
			title="Your items"
		>
			{mobile ? (
				<div className="space-y-3 p-4">
					<p className="text-muted-foreground text-sm">
						Slot {slot.number} takes {phrase}.
					</p>
					<Button
						className="w-full"
						onClick={() => setOpen(true)}
						variant="secondary"
					>
						Pick an item for slot {slot.number}
					</Button>
					<ItemPickerDialog
						{...common}
						description={`Tap an item to put one copy in slot ${slot.number}.`}
						onOpenChange={setOpen}
						open={open}
						title={`Slot ${slot.number}: ${phrase}`}
					/>
				</div>
			) : (
				<ItemPicker {...common} className="h-[32rem] p-3" key={slot.input.id} />
			)}
		</Panel>
	);
}
