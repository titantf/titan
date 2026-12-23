"use client";

import { useMemo } from "react";

import { Credits } from "@/components/core/num";
import type { PickerItem } from "@/components/items/picker/item-picker";
import {
	marketPickerItem,
	PagePicker,
} from "@/components/market/market-picker";

import { AmountForm } from "./amount-form";
import {
	LIVE_TRADE_MAX_ITEMS,
	type TradeState,
	type ViewerAction,
} from "./trade-machine";
import type { LiveTradeSession, TradeItem } from "./types";

interface TradePickerItem extends PickerItem {
	entry: TradeItem;
}

const SIDE_FULL = "Your side is full. Take an item off to add another.";
const CLOSED = "You can't change the table right now.";

/** Why an item cannot go on the table now, or null when it can. */
const blockReason = (entry: TradeItem, canEdit: boolean): string | null => {
	if (!entry.tradable) {
		return entry.lockReason ?? "This item can't be traded.";
	}
	return canEdit ? null : CLOSED;
};

/** A tile's estimated value, or that the market has none. */
const tradeValue = (item: TradePickerItem) =>
	item.entry.value === null ? (
		"No price yet"
	) : (
		<Credits cents={item.entry.value} />
	);

/**
 * The viewer's inventory under the table, in the site's item picker: a tap
 * puts an item down or takes it back. Items on the table stay in the grid,
 * ticked, so the grid does not jump; one that cannot be traded shows greyed
 * out with the reason (all of them while the table is closed to you).
 * Credits and gems sit below.
 */
export function TradeInventory({
	canEdit,
	onAction,
	session,
	trade,
}: {
	canEdit: boolean;
	onAction: (action: ViewerAction) => void;
	session: LiveTradeSession;
	trade: TradeState;
}) {
	const mine = trade.sides[session.you];
	const items = useMemo(
		() =>
			session.inventory.map(
				(entry): TradePickerItem => ({
					...marketPickerItem(entry.inventoryItemId, entry.item),
					blocked: blockReason(entry, canEdit),
					entry,
					tradable: entry.tradable,
					valueCents: entry.value,
				})
			),
		[canEdit, session.inventory]
	);
	const full = mine.items.length >= LIVE_TRADE_MAX_ITEMS;
	const count = `${mine.items.length} of ${LIVE_TRADE_MAX_ITEMS} on the table`;
	const toggle = (item: TradePickerItem) => {
		const on = mine.items.includes(item.id);
		if (!canEdit || (full && !on)) {
			return;
		}
		onAction({ itemId: item.id, type: on ? "remove_item" : "add_item" });
	};

	return (
		<section
			aria-labelledby="trade-inventory-title"
			className="overflow-hidden rounded-2xl bg-card"
			data-team={session.you}
		>
			<div className="flex min-w-0 items-baseline gap-2 border-b px-3 py-2 sm:px-4">
				<h2 className="font-semibold text-sm" id="trade-inventory-title">
					Your inventory
				</h2>
				<span className="truncate text-muted-foreground text-xs tabular-nums">
					{count}
				</span>
			</div>
			<div className="p-3 sm:p-4">
				<PagePicker
					className="h-[28rem]"
					empty={
						<p className="text-muted-foreground text-sm">
							Your inventory is empty. You can still offer credits or gems.
						</p>
					}
					footer={full ? SIDE_FULL : count}
					items={items}
					meta={tradeValue}
					onToggle={toggle}
					openLabel="Choose items"
					picked={mine.items}
					title="Your inventory"
					toolbar={
						full ? (
							<p className="text-muted-foreground text-xs" role="status">
								{SIDE_FULL}
							</p>
						) : null
					}
				/>
			</div>
			<AmountForm
				balance={session.balance}
				canEdit={canEdit}
				credits={mine.credits}
				gems={mine.gems}
				onAction={onAction}
			/>
		</section>
	);
}
