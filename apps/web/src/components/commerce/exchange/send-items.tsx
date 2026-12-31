"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { TRADE_MAX_ITEMS_PER_SIDE } from "@hype/contracts/market-limits";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { PlusIcon, XIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { Credits } from "@/components/core/num";
import { ItemTile } from "@/components/items/item-tile";
import {
	ItemPickerDialog,
	type PickerItem,
} from "@/components/items/picker/item-picker";
import { lostPicks } from "@/components/items/picker/lost-picks";
import { LostPicksNote } from "@/components/items/picker/lost-picks-note";
import { marketPickerItem } from "@/components/market/market-picker";
import type { InventoryEntry, Items } from "@/components/market/types";
import { MARKET_KEY } from "@/components/market/use-market-action";
import { api } from "@/lib/api-client";
import { countLabel, formatNumber } from "@/lib/format";
import { idTime } from "@/lib/object-id";

/** One inventory copy as the shared item picker lists it: greyed out with the reason when it cannot be traded (#6244). */
const toPickerItem = (e: InventoryEntry): PickerItem => ({
	...marketPickerItem(e.inventoryItemId, e.item),
	addedAt: idTime(e.inventoryItemId),
	blocked: e.refusals?.trade ?? null,
});

/**
 * Items to send, picked from the sender's own inventory with the site's
 * shared item picker (#937). Shows what is picked; the picker opens on
 * demand (a bottom drawer on a phone) so the send dialog stays short. A pick
 * that was sold, listed or traded meanwhile, or that is on hold now, is named
 * with a way to take it out.
 */
export function SendItems({
	selected,
	onChange,
}: {
	/** Whole items, not ids: one that is gone keeps its name. */
	selected: PickerItem[];
	onChange: (items: PickerItem[]) => void;
}) {
	const [open, setOpen] = useState(false);
	const [hint, setHint] = useState("");
	const inventory = useQuery({
		enabled: open || selected.length > 0,
		queryFn: () => api.get<Items<InventoryEntry>>("/api/market/inventory"),
		queryKey: [...MARKET_KEY, "inventory"],
	});
	const byId = useMemo(
		() =>
			new Map((inventory.data?.items ?? []).map((e) => [e.inventoryItemId, e])),
		[inventory.data]
	);
	const items = useMemo(
		() => inventory.data?.items.map(toPickerItem),
		[inventory.data]
	);
	const lost = lostPicks(selected, items);
	const lostIds = new Set(lost.map(({ item }) => item.id));
	const takeOut = (ids: string[]) =>
		onChange(selected.filter(({ id }) => !ids.includes(id)));
	const toggle = (item: PickerItem) => {
		setHint("");
		if (selected.some(({ id }) => id === item.id)) {
			takeOut([item.id]);
		} else if (selected.length >= TRADE_MAX_ITEMS_PER_SIDE) {
			setHint(`An offer holds at most ${TRADE_MAX_ITEMS_PER_SIDE} items.`);
		} else {
			onChange([...selected, item]);
		}
	};

	return (
		<div className="space-y-2">
			<div className="flex items-center justify-between gap-2">
				<p className="font-medium text-sm">
					Items{" "}
					<span className="font-normal text-muted-foreground">
						{selected.length > 0
							? countLabel(selected.length, "item")
							: "none picked"}
					</span>
				</p>
				<Button
					onClick={() => setOpen(true)}
					size="sm"
					type="button"
					variant="secondary"
				>
					<PlusIcon />
					{selected.length > 0 ? "Change items" : "Add items"}
				</Button>
			</div>
			{selected.length > lost.length ? (
				<ul className="flex flex-wrap gap-1.5">
					{selected
						.filter(({ id }) => !lostIds.has(id))
						.map(({ id, name }) => (
							<li key={id}>
								<ItemTile
									badge={
										<XIcon
											aria-hidden="true"
											className="absolute top-0 right-0 size-3.5 rounded-full bg-background"
										/>
									}
									item={byId.get(id)?.item ?? null}
									label={`Remove ${plainText(name)}`}
									onClick={() => takeOut([id])}
									size={44}
								/>
							</li>
						))}
				</ul>
			) : null}
			<LostPicksNote into="offer" lost={lost} onTakeOut={takeOut} />
			<ItemPickerDialog
				description="Nothing leaves your inventory until they accept the offer."
				empty={
					<p className="text-muted-foreground text-sm">
						Your inventory is empty.
					</p>
				}
				error={inventory.error}
				footer={
					hint ||
					`${formatNumber(selected.length)} of ${formatNumber(TRADE_MAX_ITEMS_PER_SIDE)} picked`
				}
				items={items}
				loading={inventory.isPending}
				meta={(item) =>
					item.valueCents ? <Credits cents={item.valueCents} /> : null
				}
				onOpenChange={(next) => {
					setOpen(next);
					setHint("");
				}}
				onRetry={() => inventory.refetch()}
				onToggle={toggle}
				open={open}
				picked={selected.map(({ id }) => id)}
				title="Pick items to send"
			/>
		</div>
	);
}
