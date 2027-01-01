"use client";

// The market's side of the site's one item picker (#937): how a market item
// looks to the picker, and the picker as the market's pages use it (in the
// page on a computer, a bottom drawer opened from a button on a phone).

import { Button } from "@hype/ui/components/button";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useState } from "react";

import { Credits } from "@/components/core/num";
import {
	ItemPicker,
	ItemPickerDialog,
	type ItemPickerProps,
	type PickerItem,
} from "@/components/items/picker/item-picker";

import { creditPrice } from "./browse/price-words";
import type { InventoryEntry, MarketItem } from "./types";

/** A market item as the picker shows it, whole; `id` is the inventory row. */
export const marketPickerItem = (id: string, item: MarketItem): PickerItem => ({
	...item,
	function: item.effect ?? null,
	id,
	itemId: item.id,
	valueCents: creditPrice(item) > 0 ? creditPrice(item) : null,
});

/** An inventory entry in the picker, kept whole for the feature. */
export interface EntryPickerItem extends PickerItem {
	entry: InventoryEntry;
}

/** An entry for the picker, with the feature's reason it cannot be picked. */
export const entryPickerItem = (
	entry: InventoryEntry,
	blocked: string | null = null
): EntryPickerItem => ({
	...marketPickerItem(entry.inventoryItemId, entry.item),
	blocked,
	entry,
});

/**
 * The shop price under a tile, when the shop sells the item; a price in gems
 * shows as the credits it is worth.
 */
export const shopPrice = (item: PickerItem): ReactNode =>
	item.valueCents ? <Credits cents={item.valueCents} /> : null;

/**
 * The picker on a market page: in the page (`className` sets its height) on
 * a computer; on a phone a button that opens it as a bottom drawer.
 */
export function PagePicker<T extends PickerItem>({
	className,
	description,
	footer,
	openLabel,
	title,
	...props
}: ItemPickerProps<T> & {
	className?: string;
	description?: ReactNode;
	/** Left of Done in the drawer: "3 of 10 picked". */
	footer?: ReactNode;
	/** The phone's button that opens the drawer. */
	openLabel: string;
	title: string;
}) {
	const mobile = useIsMobile();
	const [open, setOpen] = useState(false);
	if (!mobile) {
		// A phone gets this first too, until the hook has read its width: its
		// button stands there already, so nothing below it jumps.
		return (
			<>
				<ItemPicker {...props} className={cn(className, "max-md:hidden")} />
				<Button className="w-full md:hidden" type="button" variant="secondary">
					{openLabel}
				</Button>
			</>
		);
	}
	return (
		<>
			<Button
				className="w-full"
				onClick={() => setOpen(true)}
				type="button"
				variant="secondary"
			>
				{openLabel}
			</Button>
			<ItemPickerDialog
				{...props}
				description={description}
				footer={footer}
				onOpenChange={setOpen}
				open={open}
				title={title}
			/>
		</>
	);
}
