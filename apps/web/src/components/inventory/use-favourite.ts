"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { qualityName } from "@hype/contracts/quality-name";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import {
	changeRows,
	instantView,
	instantViews,
	useInstantSave,
} from "@/lib/instant-save";
import { toast } from "@/lib/toast";
import { INVENTORY_KEY, useInvalidateInventory } from "./hooks";
import type { InspectResult, InventoryRow } from "./types";
import { inspectKey } from "./use-inspect";

interface Favourite {
	/** Every copy of its kind, not this one alone. */
	group: boolean;
	on: boolean;
	row: InventoryRow;
}

const nameOf = ({ name, quality }: InventoryRow) =>
	qualityName(quality, plainText(name));

/**
 * Favourites an item, or lets it go: the mark changes on the tap, in every
 * list and in the item's window, and goes back when the save failed (#1533).
 */
export function useFavourite() {
	const t = useT();
	const invalidate = useInvalidateInventory();
	const { mutate } = useInstantSave<Favourite, unknown>({
		failed: ({ row }) => t("{item} was not changed", { item: nameOf(row) }),
		onSaved: (_result, { on, row }) =>
			toast.success(
				on
					? t("{item} favourited.", { item: nameOf(row) })
					: t("{item} unfavourited.", { item: nameOf(row) })
			),
		refresh: () => {
			invalidate();
		},
		save: ({ group, on, row }) =>
			// A present from somebody else has no item to name: that one alone.
			group && row.itemId
				? api.post("/api/inventory/items/favourite", {
						favourite: on,
						itemId: row.itemId,
						// This group only: the plain copies, those with its effect, its
						// Shiny ones, or the presents of it.
						shiny: Boolean(row.shiny),
						unusual: row.unusual?.id ?? null,
						wrapped: Boolean(row.wrap),
					})
				: api.post(`/api/inventory/items/${row.id}/favourite`, {
						favourite: on,
					}),
		scope: [...INVENTORY_KEY, "favourite"],
		views: (client, { row: { id } }) => [
			...instantViews<unknown, Favourite>(client, [...INVENTORY_KEY, "items"], {
				show: (data, { on }) =>
					changeRows<InventoryRow, unknown>(
						data,
						(row) => row.id === id,
						(row) => ({ ...row, favourite: on })
					),
			}),
			instantView<InspectResult, Favourite>({
				queryKey: inspectKey(id),
				show: (data, { on }) => ({
					...data,
					item: { ...data.item, favourite: on },
				}),
			}),
		],
	});
	return (row: InventoryRow, group = false) =>
		mutate({ group, on: !row.favourite, row });
}
