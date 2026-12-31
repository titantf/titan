"use client";

// The item part of a contract's reward (#1496): the items picked so far with
// their quantity, how many players they pay, and the site's item picker (a
// bottom drawer on a phone) to add more. Authors offer their own copies;
// staff pick from the reward catalogue. The items pay on top of the credits.
import {
	ITEM_REWARD_LIMITS as I,
	playersPaidBy,
} from "@hype/contracts/item-reward-limits";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { GiftIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { RewardRow } from "@/components/challenges/factory/reward-items";
import { ItemPickerDialog } from "@/components/items/picker/item-picker";
import { formatNumber } from "@/lib/format";

import {
	availableOf,
	type HeldCopies,
	isHeld,
	itemsLabel,
	itemsProblem,
	playersLabel,
	playersPaid,
	type RewardPick,
	type RewardStock,
	withHeld,
} from "./reward-draft";
import { useRewardItems } from "./use-reward-items";

/** The store search of staff answers from this many letters on. */
const MIN_SEARCH = 3;

const NONE_HELD: readonly HeldCopies[] = [];

/** Under an item: how many the author has and how many players that pays. */
function stockNote(
	pick: RewardPick,
	stock: RewardStock,
	shared: boolean
): string | null {
	const available = availableOf(pick, stock);
	if (available === null) {
		return null;
	}
	const has = `You have ${formatNumber(available)}`;
	return shared
		? has
		: `${has}, enough for ${playersLabel(playersPaidBy(available, pick.quantity))}`;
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

/** How many players the items pay, or why they do not pay enough. */
function PayLine({
	slots,
	stock,
	value,
}: {
	slots: number;
	stock: RewardStock;
	value: RewardPick[];
}) {
	const problem = itemsProblem(value, slots, stock);
	return (
		<p
			className={cn(
				"text-xs",
				problem ? "text-warning" : "text-muted-foreground"
			)}
			role="status"
		>
			{problem ? `${problem}.` : summary(value, slots, stock)}
		</p>
	);
}

export function RewardPicker({
	held = NONE_HELD,
	onChange,
	slots,
	value,
}: {
	/** Copies already held for what is being edited. */
	held?: readonly HeldCopies[];
	onChange: (value: RewardPick[]) => void;
	/** null: one of several rewards that share the items (an event campaign). */
	slots: number | null;
	value: RewardPick[];
}) {
	const [open, setOpen] = useState(false);
	const [q, setQ] = useState("");
	const base = useRewardItems();
	const search = useRewardItems(q);
	const stock = withHeld(base.data ?? null, held);
	const own = isHeld(stock);
	const maxQuantity = base.data?.maxQuantity ?? I.quantityMax;
	const picked = useMemo(() => value.map((pick) => pick.item.id), [value]);
	// Picked items stay listed (to take them out again) next to the results.
	const items = useMemo(() => {
		const found = withHeld(search.data ?? null, held)?.items;
		if (!found) {
			return;
		}
		const ids = new Set(found.map((item) => item.id));
		return [
			...value.map((pick) => pick.item).filter((item) => !ids.has(item.id)),
			...found,
		].map((item) => ({ ...item, count: item.available }));
	}, [held, search.data, value]);
	const full = value.length >= I.kindsMax;
	const toggle = (item: RewardPick["item"]) => {
		if (picked.includes(item.id)) {
			onChange(value.filter((pick) => pick.item.id !== item.id));
		} else if (!full) {
			onChange([...value, { item, quantity: 1 }]);
		}
	};
	const searchHint =
		stock && !own && q.length < MIN_SEARCH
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
							note={stockNote(pick, stock, slots === null)}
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
			{slots === null ? null : (
				<PayLine slots={slots} stock={stock} value={value} />
			)}
			<ItemPickerDialog
				defaultSort="name"
				description={
					own
						? "Items from your inventory that can be given away. Copies stay with you when they are equipped, a favourite, on hold, in an open trade, or have paint, a name or anything else of their own. Tap an item to add it or take it out."
						: "Search the reward items by name. Tap an item to add it or take it out."
				}
				empty={
					<p className="text-muted-foreground text-sm">
						{searchHint ??
							"You have no items that can be a reward. Medals and gift cards stay with you, and so do copies that are equipped, a favourite, on hold, in an open trade, or have paint, a name or anything else of their own."}
					</p>
				}
				error={search.error}
				footer={
					full
						? `${itemsLabel(I.kindsMax)} picked, the most for one reward`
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
