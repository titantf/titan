"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { ReactNode } from "react";

import { CurrencyText } from "@/components/core/currency-amount";
import { ItemTile } from "@/components/items/item-tile";
import {
	creditPrice,
	listingCap,
} from "@/components/market/browse/price-words";
import type { InventoryEntry } from "@/components/market/types";

/**
 * The picked item next to the price fields. `error` is the inline message of
 * the form ("Pick an item"); the name takes focus when the form fails on it.
 */
export function PickedItem({
	entry,
	error,
	capNote,
}: {
	entry: InventoryEntry | null;
	error?: ReactNode;
	/** What the price cap means in this form. */
	capNote: (cap: number) => string;
}) {
	const cap = entry ? listingCap(creditPrice(entry.item)) : null;
	return (
		<div className="flex min-w-0 items-center gap-3">
			<ItemTile
				item={entry?.item ?? null}
				preview={false}
				size={48}
				tooltip={false}
			/>
			<div className="min-w-0 text-sm">
				<p
					className="truncate font-medium outline-none"
					id="listing-item"
					tabIndex={-1}
				>
					{entry
						? `${entry.item.quality} ${plainText(entry.item.name)}`
						: "Pick an item"}
				</p>
				{error}
				<p className="text-muted-foreground text-xs">
					<CurrencyText>
						{cap === null ? "No price cap" : capNote(cap)}
					</CurrencyText>
				</p>
			</div>
		</div>
	);
}
