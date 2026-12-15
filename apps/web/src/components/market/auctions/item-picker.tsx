"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Input } from "@hype/ui/components/input";
import { ScrollArea } from "@hype/ui/components/scroll-area";
import { cn } from "@hype/ui/lib/utils";
import { HeartIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useMemo, useState } from "react";
import { listingCap } from "@/components/market/browse/price-words";
import { ItemImage, ItemTooltip } from "@/components/market/item-tile";
import type { InventoryEntry } from "@/components/market/types";
import { formatCredits } from "@/lib/format";

/**
 * The inventory grid of the sell dialog (same tiles and rules as today's
 * `sell-item-dialog.tsx`, which should use this once the branches merge):
 * search, pick one item, favourites cannot be picked and say why.
 */
export function ItemPicker({
	entries,
	selectedId,
	onPick,
	status,
}: {
	entries: InventoryEntry[];
	selectedId: string | undefined;
	onPick: (entry: InventoryEntry) => void;
	/** Loading skeleton or load error, drawn inside the box. */
	status?: ReactNode;
}) {
	const [search, setSearch] = useState("");
	const filtered = useMemo(() => {
		const q = search.trim().toUpperCase();
		return entries.filter((e) =>
			`${e.item.quality} ${plainText(e.item.name)}`.toUpperCase().includes(q)
		);
	}, [entries, search]);

	return (
		<div className="space-y-2">
			<Input
				aria-label="Search your inventory"
				onChange={(e) => setSearch(e.target.value)}
				placeholder="Search your inventory…"
				value={search}
			/>
			<ScrollArea className="h-44 rounded-md bg-tint sm:h-52">
				{status}
				{!status && filtered.length === 0 ? (
					<p className="p-6 text-center text-muted-foreground text-sm">
						No items found.{" "}
						<Link className="underline" href="/inventory">
							Open inventory
						</Link>
					</p>
				) : null}
				<div className="grid grid-cols-5 gap-2 p-2 sm:grid-cols-8">
					{filtered.map((entry) => {
						const isSelected = selectedId === entry.inventoryItemId;
						return (
							<ItemTooltip
								extra={
									entry.favourite ? (
										<p className="text-xs">Favourited items cannot be sold.</p>
									) : null
								}
								item={entry.item}
								key={entry.inventoryItemId}
								trigger={
									<button
										aria-describedby={
											entry.favourite ? "sell-favourite-note" : undefined
										}
										aria-disabled={entry.favourite || undefined}
										aria-label={`${entry.item.quality} ${plainText(entry.item.name)}`}
										aria-pressed={isSelected}
										className={cn(
											"relative rounded-md p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring aria-disabled:opacity-40",
											isSelected && "bg-foreground/10 ring-2 ring-foreground"
										)}
										onClick={() => {
											if (!entry.favourite) {
												onPick(entry);
											}
										}}
										type="button"
									/>
								}
							>
								<ItemImage item={entry.item} />
								{entry.favourite ? (
									<HeartIcon
										aria-hidden="true"
										className="absolute top-1 right-1 size-3 fill-current"
									/>
								) : null}
							</ItemTooltip>
						);
					})}
				</div>
			</ScrollArea>
			{filtered.some((e) => e.favourite) ? (
				<p className="text-muted-foreground text-xs" id="sell-favourite-note">
					Favourited items (
					<HeartIcon
						aria-label="heart"
						className="inline size-3 fill-current align-[-1px]"
					/>
					) cannot be sold. Unfavourite them in your inventory first.
				</p>
			) : null}
		</div>
	);
}

/**
 * The picked item next to the price fields. `error` is the inline message of
 * the form ("Pick an item"); the name takes focus when the form fails on it.
 */
export function PickedItem({
	entry,
	error,
	capNote,
}: {
	entry: InventoryEntry | null;
	error?: ReactNode;
	/** What the price cap means in this form. */
	capNote: (cap: number) => string;
}) {
	const cap = entry ? listingCap(entry.item.price) : null;
	return (
		<div className="flex min-w-0 items-center gap-3">
			<ItemImage
				className="size-12 shrink-0"
				item={entry?.item ?? null}
				preview={false}
			/>
			<div className="min-w-0 text-sm">
				<p
					className="truncate font-medium outline-none"
					id="listing-item"
					tabIndex={-1}
				>
					{entry
						? `${entry.item.quality} ${plainText(entry.item.name)}`
						: "Pick an item"}
				</p>
				{error}
				<p className="text-muted-foreground text-xs">
					{cap === null ? "No price cap" : capNote(cap)}
				</p>
			</div>
		</div>
	);
}

export const fixedCapNote = (cap: number) =>
	`Max ${formatCredits(cap)} (2× shop price)`;
