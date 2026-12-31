"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
	ItemGrid,
	ItemGridSkeleton,
	ItemTile,
} from "@/components/items/item-tile";
import { firstLoadError, QueryState } from "@/components/site/query-state";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";

import { INVENTORY_KEY, useActionError, useInvalidateInventory } from "./hooks";
import type { CollectionItem, InventoryRow } from "./types";

/** The copy that was pressed, and the item of the book it goes into. */
interface SlotPress {
	copyId: string;
	into: CollectionItem;
}

/** load_available_items_for_collection.php + slot_item.php */
export function SlotDialog({
	item,
	onClose,
}: {
	item: CollectionItem | null;
	onClose: () => void;
}) {
	const t = useT();
	const invalidate = useInvalidateInventory();
	const copies = useQuery({
		enabled: Boolean(item),
		queryFn: () =>
			api.get<{ items: InventoryRow[] }>(
				`/api/inventory/collection/available/${item?.itemId}`
			),
		queryKey: [...INVENTORY_KEY, "collection-available", item?.itemId],
	});
	const slot = useMutation({
		mutationFn: ({ copyId }: SlotPress) =>
			api.post<{ reward: number }>(`/api/inventory/items/${copyId}/slot`),
		onError: useActionError(),
		onSuccess: (res, { into }) => {
			const name = `${into.quality} ${plainText(into.name)}`;
			toast.success(
				res.reward
					? t("{item} was slotted into your collection book (+{xp} XP).", {
							item: name,
							xp: formatNumber(res.reward),
						})
					: t("{item} was slotted into your collection book.", { item: name })
			);
			// Closed meanwhile, and maybe opened for another item: that one stays.
			if (item?.itemId === into.itemId) {
				onClose();
			}
			invalidate();
		},
	});

	return (
		<Dialog
			onOpenChange={(open) => (open ? null : onClose())}
			open={Boolean(item)}
		>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>{t("Select item to slot")}</DialogTitle>
					<DialogDescription>
						{t(
							"The copy you pick moves from your backpack into your collection book. You can take it out again whenever you want."
						)}
					</DialogDescription>
				</DialogHeader>
				<QueryState
					empty={
						<p className="text-muted-foreground text-sm">
							{t("You do not have any items of this type to slot in.")}
						</p>
					}
					error={firstLoadError(copies)}
					errorTitle={t("Couldn't load your copies")}
					isEmpty={!copies.data?.items.length}
					loading={copies.isPending}
					onRetry={() => copies.refetch()}
					skeleton={<ItemGridSkeleton count={4} />}
				>
					<ItemGrid>
						{copies.data?.items.map((row) => (
							<ItemTile
								disabled={slot.isPending}
								favourite={row.favourite}
								item={row}
								key={row.id}
								onClick={() =>
									item && slot.mutate({ copyId: row.id, into: item })
								}
							/>
						))}
					</ItemGrid>
				</QueryState>
			</DialogContent>
		</Dialog>
	);
}
