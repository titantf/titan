"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleSlashIcon } from "lucide-react";
import { useRef } from "react";
import { QueryError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { PRESETS } from "./constants";
import { INVENTORY_KEY, toastError, useInvalidateInventory } from "./hooks";
import { ItemGrid, ItemTile, RandomTile } from "./item-tile";
import { EMPTY_POOL_WARNING } from "./loadout-slot-tile";
import type {
	InventoryRow,
	LoadoutSlotResponse,
	LoadoutSlotView,
} from "./types";

/**
 * load_inventory_items_for_loadout.php modal + equip/random/unequip. A chunk
 * of its own: loadout-manager.tsx loads it when a slot is first pressed.
 */
export function SlotPicker({
	target,
	onClose,
}: {
	target: { preset: number; slot: LoadoutSlotView } | null;
	onClose: () => void;
}) {
	const invalidate = useInvalidateInventory();
	const popup = useRef<HTMLDivElement>(null);
	const category = target?.slot.category ?? "";
	const options = useQuery({
		enabled: Boolean(target),
		queryFn: () =>
			api.get<{ items: InventoryRow[] }>("/api/inventory/loadout/options", {
				category,
			}),
		queryKey: [...INVENTORY_KEY, "loadout-options", category],
	});

	const change = useMutation({
		mutationFn: (body: { inventoryId: string } | { random: true } | null) => {
			if (!target) {
				return Promise.resolve(null);
			}
			const path = `/api/inventory/loadout/${target.preset}/${target.slot.slot}`;
			return body
				? api.put<LoadoutSlotResponse>(path, body)
				: api.delete<LoadoutSlotResponse>(path);
		},
		onError: toastError,
		onSuccess: async (res) => {
			const slot = res?.slot;
			if (slot?.random && slot.poolSize === 0) {
				toast.warning(EMPTY_POOL_WARNING);
			} else if (slot?.random && slot.rolled) {
				toast.success(
					`Random Item: ${slot.rolled.quality} ${plainText(slot.rolled.name)} for now`
				);
			}
			await invalidate();
			onClose();
		},
	});

	return (
		<Dialog
			onOpenChange={(open) => (open ? null : onClose())}
			open={Boolean(target)}
		>
			<DialogContent
				className="sm:max-w-2xl"
				// Focus the dialog itself (tabIndex -1), not the first tile: every
				// tile has a tooltip that opens on keyboard focus and would take the
				// first Escape, so a keyboard user could not close the picker with
				// one press. Tab then reaches the tiles.
				initialFocus={popup}
				ref={popup}
			>
				<DialogHeader>
					<DialogTitle>Select item to equip</DialogTitle>
					<DialogDescription>
						{target
							? `${target.slot.label} · Preset ${PRESETS[target.preset]}`
							: null}
					</DialogDescription>
				</DialogHeader>
				<ItemGrid className="max-h-[60vh] overflow-y-auto">
					<Tooltip>
						<TooltipTrigger
							render={
								<button
									aria-label="Empty slot"
									className="flex size-20 items-center justify-center rounded-md border-2 border-dashed bg-muted/40 hover:bg-muted"
									onClick={() => change.mutate(null)}
									type="button"
								/>
							}
						>
							<CircleSlashIcon className="size-6 text-muted-foreground" />
						</TooltipTrigger>
						<TooltipContent>Empty Slot</TooltipContent>
					</Tooltip>
					<RandomTile onClick={() => change.mutate({ random: true })} />
					{options.isPending
						? Array.from({ length: 6 }, (_, i) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: static skeleton
								<Skeleton className="size-20" key={i} />
							))
						: null}
					{options.data?.items.map((row) => (
						<ItemTile
							count={row.count}
							disabled={change.isPending}
							favourite={row.favourite}
							item={row}
							key={row.id}
							onClick={() => change.mutate({ inventoryId: row.id })}
						/>
					))}
				</ItemGrid>
				{options.error ? (
					<QueryError
						error={options.error}
						onRetry={() => options.refetch()}
						title="Couldn't load your items"
					/>
				) : null}
				{options.data && !options.data.items.some((row) => row.favourite) ? (
					<p className="text-sm text-warning">
						Random Item: {EMPTY_POOL_WARNING}
					</p>
				) : null}
				{options.data && options.data.items.length === 0 ? (
					<p className="text-muted-foreground text-sm">
						You do not own any {category} items.
					</p>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
