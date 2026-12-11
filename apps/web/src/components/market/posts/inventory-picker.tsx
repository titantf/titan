"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	TRADE_POST_MAX_HAS,
	TRADE_POST_MAX_POSTS_PER_ITEM,
} from "@hype/contracts/trade-post-limits";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useMemo, useState } from "react";

import { QueryError } from "@/components/site/query-state";

import { ItemImage, ItemTooltip } from "../item-tile";
import type { InventoryEntry } from "../types";

/**
 * Pick the items of the Has side from the player's own inventory (the same
 * `/api/market/inventory` list the trade offer builder and the sell dialog
 * use). A tile is a toggle. Picking does not lock or move the item. Items
 * already on 2 other open posts cannot be picked.
 */
export function InventoryPicker({
	inventory,
	selected,
	onChange,
	blocked,
	searchId,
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
	/** Id of the search field: the form's "pick something" error points at it. */
	searchId: string;
	invalid?: { "aria-describedby"?: string; "aria-invalid"?: true };
	error?: ReactNode;
}) {
	const [search, setSearch] = useState("");
	const picked = useMemo(() => new Set(selected), [selected]);
	const items = inventory.data?.items;
	const shown = useMemo(() => {
		const q = search.trim().toUpperCase();
		return (items ?? []).filter((e) =>
			`${e.item.quality} ${plainText(e.item.name)}`.toUpperCase().includes(q)
		);
	}, [items, search]);
	const full = selected.length >= TRADE_POST_MAX_HAS;
	const toggle = (id: string) =>
		onChange(
			picked.has(id) ? selected.filter((x) => x !== id) : [...selected, id]
		);

	return (
		<div className="space-y-2">
			<div className="flex flex-wrap items-end justify-between gap-2">
				<div className="min-w-0 flex-1 space-y-1.5">
					<Label htmlFor={searchId}>Items from your inventory</Label>
					<Input
						autoComplete="off"
						id={searchId}
						onChange={(e) => setSearch(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter") {
								e.preventDefault();
							}
						}}
						placeholder="Search your inventory"
						type="search"
						value={search}
						{...invalid}
					/>
				</div>
				<p className="text-muted-foreground text-sm tabular-nums">
					{selected.length} of {TRADE_POST_MAX_HAS} picked
				</p>
			</div>
			{error}
			<div className="bg-tint max-h-80 overflow-y-auto rounded-lg p-2">
				{inventory.isPending ? (
					<div className="grid grid-cols-5 gap-2 sm:grid-cols-8 lg:grid-cols-10">
						{Array.from({ length: 20 }, (_, i) => (
							<Skeleton className="aspect-square" key={String(i)} />
						))}
					</div>
				) : null}
				{inventory.error ? (
					<QueryError
						error={inventory.error}
						onRetry={() => inventory.refetch()}
						title="Couldn't load your inventory"
					/>
				) : null}
				{items && items.length === 0 ? (
					<p className="text-muted-foreground p-6 text-center text-sm">
						Your inventory is empty, so there is no item to post yet. You can
						still post credits or gems, or get items in the{" "}
						<Link className="underline underline-offset-2" href="/shop">
							shop
						</Link>
						.
					</p>
				) : null}
				{items && items.length > 0 && shown.length === 0 ? (
					<p className="text-muted-foreground p-6 text-center text-sm">
						No item in your inventory matches that name.
					</p>
				) : null}
				<div className="grid grid-cols-5 gap-2 sm:grid-cols-8 lg:grid-cols-10">
					{shown.map((entry) => {
						const on = picked.has(entry.inventoryItemId);
						const atLimit = blocked.has(entry.inventoryItemId) && !on;
						const disabled = atLimit || (full && !on);
						const name = `${entry.item.quality} ${plainText(entry.item.name)}`;
						return (
							<ItemTooltip
								extra={
									atLimit ? (
										<p className="text-xs">
											Already on {TRADE_POST_MAX_POSTS_PER_ITEM} of your open
											posts.
										</p>
									) : undefined
								}
								item={entry.item}
								key={entry.inventoryItemId}
								trigger={
									<button
										aria-disabled={disabled}
										aria-label={
											atLimit
												? `${name}, already on ${TRADE_POST_MAX_POSTS_PER_ITEM} of your open posts`
												: name
										}
										aria-pressed={on}
										className={cn(
											"focus-visible:ring-ring relative rounded-md p-0.5 outline-none focus-visible:ring-2",
											on && "bg-brand/30",
											disabled && "opacity-40"
										)}
										onClick={() => {
											if (!disabled) {
												toggle(entry.inventoryItemId);
											}
										}}
										type="button"
									/>
								}
							>
								<ItemImage item={entry.item} />
								{on ? (
									<span className="bg-brand text-brand-foreground absolute top-0 right-0 flex size-4 items-center justify-center rounded-full">
										<CheckIcon aria-hidden="true" className="size-3" />
									</span>
								) : null}
							</ItemTooltip>
						);
					})}
				</div>
			</div>
			<p className="text-muted-foreground text-xs">
				Picking an item does not lock it. It stays in your inventory until you
				accept a trade offer. An item can be on at most{" "}
				{TRADE_POST_MAX_POSTS_PER_ITEM} of your open posts.
			</p>
		</div>
	);
}
