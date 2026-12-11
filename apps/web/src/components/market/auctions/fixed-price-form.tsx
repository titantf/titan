"use client";

import { Button } from "@hype/ui/components/button";
import { DialogFooter } from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useState } from "react";

import type {
	CreateListingBody,
	InventoryEntry,
} from "@/components/market/types";
import { useFormErrors } from "@/hooks/use-form-errors";

import { fixedCapNote, PickedItem } from "./item-picker";

/**
 * The fixed-price half of the sell dialog: today's form (same field ids and
 * the same "List item" button), fed by props instead of its own API call.
 */
export function FixedPriceForm({
	entry,
	pending,
	onSubmit,
}: {
	entry: InventoryEntry | null;
	pending: boolean;
	onSubmit: (body: CreateListingBody) => void;
}) {
	const [price, setPrice] = useState("");
	const form = useFormErrors();
	return (
		<form
			className="grid gap-3 sm:grid-cols-[1fr_10rem] sm:items-end"
			noValidate
			onSubmit={form.onSubmit(
				() => {
					if (entry) {
						onSubmit({ inventoryItemId: entry.inventoryItemId, price });
					}
				},
				() => ({
					"listing-item": entry ? null : "Pick an item to list.",
					"listing-price": Number(price) > 0 ? null : "Enter a price above $0.",
				})
			)}
		>
			<PickedItem
				capNote={fixedCapNote}
				entry={entry}
				error={form.error("listing-item")}
			/>
			<div className="space-y-1">
				<Label htmlFor="listing-price">Price ($)</Label>
				<Input
					id="listing-price"
					inputMode="decimal"
					min="0.01"
					onChange={(e) => {
						setPrice(e.target.value);
						form.clear("listing-price");
					}}
					placeholder="9.99"
					step="0.01"
					type="number"
					value={price}
					{...form.invalid("listing-price")}
				/>
				{form.error("listing-price")}
			</div>
			<DialogFooter className="sm:col-span-2">
				<Button disabled={pending} type="submit">
					{pending ? "Listing…" : "List item"}
				</Button>
			</DialogFooter>
		</form>
	);
}
