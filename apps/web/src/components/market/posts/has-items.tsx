"use client";

import {
	TRADE_POST_MAX_HAS,
	TRADE_POST_MAX_POSTS_PER_ITEM,
} from "@hype/contracts/trade-post-limits";
import { Label } from "@hype/ui/components/label";
import Link from "next/link";
import { type ReactNode, useMemo, useState } from "react";

import { isSubmitEnter } from "@/lib/keys";

import { entryPickerItem, PagePicker, shopPrice } from "../market-picker";
import type { InventoryEntry } from "../types";

const AT_LIMIT = `Already on ${TRADE_POST_MAX_POSTS_PER_ITEM} of your open posts.`;

function NothingToPost() {
	return (
		<p className="text-muted-foreground text-sm">
			Your inventory is empty, so there is no item to post yet. You can still
			post credits or gems, or get items in the{" "}
			<Link className="underline underline-offset-2" href="/shop">
				shop
			</Link>
			.
		</p>
	);
}

/**
 * Pick the items of the Has side from the player's own inventory (the same
 * `/api/market/inventory` list the trade offer builder and the sell dialog
 * use), in the site's item picker. A tile is a toggle. Picking does not lock
 * or move the item. An item already on the most open posts allowed shows
 * greyed out with the reason.
 */
export function HasItems({
	inventory,
	selected,
	onChange,
	blocked,
	fieldId,
	invalid,
	error,
}: {
	inventory: {
		data?: { items: InventoryEntry[] };
		error: unknown;
		isPending: boolean;
		refetch: () => unknown;
	};
	selected: string[];
	onChange: (next: string[]) => void;
	/** Inventory ids that are already on the most posts allowed. */
	blocked: ReadonlySet<string>;
	/** Id of the count field the form's "pick something" error points at. */
	fieldId: string;
	invalid?: { "aria-describedby"?: string; "aria-invalid"?: true };
	error?: ReactNode;
}) {
	const [hint, setHint] = useState("");
	const entries = inventory.data?.items;
	// Not keyed on `selected`: a new list would send the grid back to the top.
	const items = useMemo(
		() =>
			entries?.map((e) =>
				entryPickerItem(
					e,
					e.refusals?.trade ??
						(blocked.has(e.inventoryItemId) ? AT_LIMIT : null)
				)
			),
		[entries, blocked]
	);
	const toggle = (id: string) => {
		setHint("");
		if (selected.includes(id)) {
			onChange(selected.filter((x) => x !== id));
		} else if (selected.length >= TRADE_POST_MAX_HAS) {
			setHint(`A post can have at most ${TRADE_POST_MAX_HAS} items.`);
		} else {
			onChange([...selected, id]);
		}
	};
	const count = `${selected.length} of ${TRADE_POST_MAX_HAS} picked`;

	return (
		// The search sits inside the post form: Enter must not send the form.
		// biome-ignore lint/a11y/noStaticElementInteractions: only stops Enter in the search from sending the form
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: same
		<div
			className="space-y-2"
			onKeyDown={(e) => {
				if (isSubmitEnter(e) && e.target instanceof HTMLInputElement) {
					e.preventDefault();
				}
			}}
		>
			{/* The count is a read-only field: the form's "pick something" error
			    marks it and moves focus to it, and its label names the error. */}
			<div className="flex flex-wrap items-center justify-between gap-2">
				<Label htmlFor={fieldId}>Items from your inventory</Label>
				<input
					{...invalid}
					className="field-sizing-content rounded-sm bg-transparent text-right text-muted-foreground text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
					id={fieldId}
					readOnly
					size={count.length}
					value={count}
				/>
			</div>
			{error}
			<PagePicker
				className="h-[30rem] rounded-xl bg-tint/50 p-3"
				empty={<NothingToPost />}
				error={inventory.error}
				footer={hint || count}
				items={items}
				loading={inventory.isPending}
				meta={shopPrice}
				onRetry={() => inventory.refetch()}
				onToggle={(item) => toggle(item.id)}
				openLabel={selected.length > 0 ? "Change items" : "Choose items"}
				picked={selected}
				title="Items from your inventory"
			/>
			<p
				aria-live="polite"
				className="min-h-5 text-sm text-warning"
				role="status"
			>
				{hint}
			</p>
			<p className="text-muted-foreground text-xs">
				Picking an item does not lock it. It stays in your inventory until you
				accept a trade offer. An item can be on at most{" "}
				{TRADE_POST_MAX_POSTS_PER_ITEM} of your open posts.
			</p>
		</div>
	);
}
