"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { CircleSlashIcon, ShuffleIcon } from "lucide-react";

import { ItemPickerDialog } from "@/components/items/picker/item-picker";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { PRESETS } from "./constants";
import { INVENTORY_KEY } from "./hooks";
import type { SlotChange } from "./loadout-changes";
import { EMPTY_POOL_WARNING } from "./loadout-slot-tile";
import type { InventoryRow, LoadoutSlotView } from "./types";
import { useSaveSlots } from "./use-loadout";

/** Empty slot and Random item, above the search like the items' own tiles. */
function SlotChoices({
	noFavourites,
	onChange,
}: {
	noFavourites: boolean;
	onChange: (body: SlotChange["body"]) => void;
}) {
	return (
		<div className="flex flex-col gap-1.5">
			<div className="grid grid-cols-2 gap-2">
				<Button onClick={() => onChange(null)} variant="outline">
					<CircleSlashIcon aria-hidden="true" />
					Empty slot
				</Button>
				<Button onClick={() => onChange({ random: true })} variant="outline">
					<ShuffleIcon aria-hidden="true" />
					Random item
				</Button>
			</div>
			<p className="text-muted-foreground text-xs">
				Random item picks one of your favourite items that fit this slot, and
				again every time you connect.
				{noFavourites ? (
					<span className="text-warning"> {EMPTY_POOL_WARNING}</span>
				) : null}
			</p>
		</div>
	);
}

/**
 * "Select item to equip" for one loadout slot (#158, #937): the site's
 * shared item picker with search, filters and sort, plus Empty slot and
 * Random item. A tap closes it with the item in its
 * slot; the save follows (`useSaveSlots`). A chunk of its own: loadout-manager.tsx
 * loads it when a slot is first pressed.
 */
export function SlotPicker({
	target,
	onClose,
}: {
	target: { preset: number; slot: LoadoutSlotView } | null;
	onClose: () => void;
}) {
	const category = target?.slot.category ?? "";
	const options = useQuery({
		enabled: Boolean(target),
		queryFn: () =>
			api.get<{ items: InventoryRow[] }>("/api/inventory/loadout/options", {
				category,
			}),
		queryKey: [...INVENTORY_KEY, "loadout-options", category],
	});

	const favourites = options.data
		? new Set(
				options.data.items
					.filter((row) => row.favourite)
					.map((row) => row.itemId)
			).size
		: null;

	const save = useSaveSlots(([slot]) => {
		if (slot?.random && slot.poolSize === 0) {
			toast.warning(EMPTY_POOL_WARNING);
		} else if (slot?.random && slot.rolled) {
			toast.success(
				`Random Item: ${slot.rolled.quality} ${plainText(slot.rolled.name)} for now`
			);
		}
	});
	const apply = (change: Omit<SlotChange, "slot">) => {
		if (target) {
			const { preset, slot } = target;
			save.mutate({ changes: [{ ...change, slot }], preset });
			onClose();
		}
	};
	const kind = itemTypeName(category);

	return (
		<ItemPickerDialog
			description={
				target
					? `${target.slot.label} · Preset ${PRESETS[target.preset]}`
					: null
			}
			doneLabel="Close"
			empty={
				<p className="text-muted-foreground text-sm">
					You do not own any {kind} items.
				</p>
			}
			error={options.error}
			items={options.data?.items}
			loading={options.isPending}
			meta={(row) => (row.favourite ? "Favourite" : null)}
			onOpenChange={(open) => (open ? null : onClose())}
			onRetry={() => options.refetch()}
			onToggle={(row) =>
				apply({
					body: { inventoryId: row.id },
					item: row,
					itemId: row.itemId,
				})
			}
			open={Boolean(target)}
			picked={[]}
			title="Select item to equip"
			toolbar={
				<SlotChoices
					noFavourites={favourites === 0}
					onChange={(body) => apply({ body, poolSize: favourites })}
				/>
			}
		/>
	);
}
