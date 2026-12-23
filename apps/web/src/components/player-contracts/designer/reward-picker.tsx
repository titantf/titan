"use client";

// The item part of a contract's reward (#1496): the items picked so far with
// their quantity, how many players they pay, and the site's item picker (a
// bottom drawer on a phone) to add more. Authors offer their own copies;
// staff pick from the reward catalogue. The items pay on top of the credits.
import {
	ITEM_REWARD_LIMITS as I,
	playersPaidBy,
} from "@hype/contracts/item-reward-limits";
import type { RewardItemChoice } from "@hype/contracts/item-rewards";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { GiftIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { RewardRow } from "@/components/challenges/factory/reward-items";
import { ItemPickerDialog } from "@/components/items/picker/item-picker";
import { formatNumber } from "@/lib/format";

import {
	availableOf,
	isHeld,
	itemsLabel,
	itemsProblem,
	playersLabel,
	playersPaid,
	type RewardPick,
	type RewardStock,
} from "./reward-draft";
import { useRewardItems } from "./use-reward-items";

/** The store search of staff answers from this many letters on. */
const MIN_SEARCH = 3;

/** Under an item: how many the author has and how many players that pays. */
function stockNote(pick: RewardPick, stock: RewardStock): string | null {
	const available = availableOf(pick, stock);
	return available === null
		? null
		: `You have ${formatNumber(available)}, enough for ${playersLabel(playersPaidBy(available, pick.quantity))}`;
}

/** What is being offered, said before and after items are picked. */
function summary(
	value: RewardPick[],
	slots: number,
	stock: RewardStock
): string {
	if (!stock) {
		return "Items are paid on top of the credits.";
	}
	if (!isHeld(stock)) {
		return "Staff can give any item that is allowed as a reward. Nothing is taken from your inventory.";
	}
	if (value.length === 0) {
		return "Offer items from your own inventory, on top of the credits or instead of them.";
	}
	const paid = playersPaid(value, stock) ?? 0;
	return `Your items can pay ${playersLabel(paid)}; this contract pays ${formatNumber(slots)}. They leave your inventory when you post, and what is left comes back when the contract ends.`;
}

export function RewardPicker({
	onChange,
	slots,
	value,
}: {
	onChange: (value: RewardPick[]) => void;
	slots: number;
	value: RewardPick[];
}) {
	const [open, setOpen] = useState(false);
	const [q, setQ] = useState("");
	const base = useRewardItems();
	const search = useRewardItems(q);
	const stock = base.data ?? null;
	const held = isHeld(stock);
	const maxQuantity = stock?.maxQuantity ?? I.quantityMax;
	const picked = useMemo(() => value.map((pick) => pick.item.id), [value]);
	const found = search.data?.items;
	// Picked items stay listed (to take them out again) next to the results.
	const items = useMemo(() => {
		if (!found) {
			return;
		}
		const ids = new Set(found.map((item) => item.id));
		return [
			...value.map((pick) => pick.item).filter((item) => !ids.has(item.id)),
			...found,
		].map((item) => ({ ...item, count: item.available }));
	}, [found, value]);
	const full = value.length >= I.kindsMax;
	const toggle = (item: RewardItemChoice) => {
		if (picked.includes(item.id)) {
			onChange(value.filter((pick) => pick.item.id !== item.id));
		} else if (!full) {
			onChange([...value, { item, quantity: 1 }]);
		}
	};
	const problem = itemsProblem(value, slots, stock);
	const searchHint =
		stock && !held && q.length < MIN_SEARCH
			? `Type at least ${MIN_SEARCH} letters to search the reward items.`
			: null;
	return (
		<div className="space-y-2">
			{value.length > 0 ? (
				<ul className="space-y-1.5">
					{value.map((pick) => (
						<RewardRow
							key={pick.item.id}
							maxQuantity={maxQuantity}
							note={stockNote(pick, stock)}
							onQuantity={(quantity) =>
								onChange(
									value.map((p) =>
										p.item.id === pick.item.id ? { ...p, quantity } : p
									)
								)
							}
							onRemove={() =>
								onChange(value.filter((p) => p.item.id !== pick.item.id))
							}
							reward={pick}
						/>
					))}
				</ul>
			) : null}
			<Button
				onClick={() => setOpen(true)}
				size="sm"
				type="button"
				variant="secondary"
			>
				<GiftIcon aria-hidden="true" />
				{value.length > 0 ? "Change items" : "Add items to the reward"}
			</Button>
			<p
				className={cn(
					"text-xs",
					problem ? "text-warning" : "text-muted-foreground"
				)}
				role="status"
			>
				{problem ? `${problem}.` : summary(value, slots, stock)}
			</p>
			<ItemPickerDialog
				defaultSort="name"
				description={
					held
						? "Items from your inventory that can be given away. Equipped and favourited copies stay with you. Tap an item to add it or take it out."
						: "Search the reward items by name. Tap an item to add it or take it out."
				}
				empty={
					<p className="text-muted-foreground text-sm">
						{searchHint ??
							"You have no items that can be a reward. Medals, gift cards, equipped and favourited items stay with you."}
					</p>
				}
				error={search.error}
				footer={
					full
						? `${itemsLabel(I.kindsMax)} picked, the most for one contract`
						: `${value.length} of ${I.kindsMax} picked`
				}
				items={items}
				loading={search.isPending}
				onOpenChange={setOpen}
				onRetry={() => search.refetch()}
				onSearch={setQ}
				onToggle={toggle}
				open={open}
				picked={picked}
				title="Reward items"
				toolbar={
					searchHint && (items?.length ?? 0) > 0 ? (
						<p className="text-muted-foreground text-xs" role="status">
							{searchHint}
						</p>
					) : null
				}
			/>
		</div>
	);
}
