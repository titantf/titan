"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { ScrollArea } from "@hype/ui/components/scroll-area";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, HeartIcon, SearchIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { ItemImage, ItemTooltip } from "../item-tile";
import type { InventoryEntry } from "../types";

const FAVOURITE_NOTE_ID = "sell-favourite-note";
const GRID = "grid grid-cols-4 gap-1.5 p-2 sm:grid-cols-6";

/**
 * Step one of selling: pick the copy to sell from the inventory. A search
 * field over a grid of tiles in their quality frames; the picked tile is
 * marked. A favourited item stays visible and focusable so its reason can be
 * read, but cannot be picked. Presentation only: the caller owns the list
 * and the pick.
 */
export function SellItemPicker({
	entries,
	loading,
	error,
	onRetry,
	selectedId,
	onPick,
}: {
	/** The viewer's inventory; undefined until it loaded. */
	entries: InventoryEntry[] | undefined;
	loading: boolean;
	error: unknown;
	onRetry: () => void;
	selectedId: string | undefined;
	onPick: (entry: InventoryEntry) => void;
}) {
	const [search, setSearch] = useState("");
	const q = search.trim().toUpperCase();
	const filtered = (entries ?? []).filter((e) =>
		`${e.item.quality} ${plainText(e.item.name)}`.toUpperCase().includes(q)
	);
	return (
		<div className="space-y-2">
			<div className="relative">
				<SearchIcon
					aria-hidden="true"
					className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
				/>
				<Input
					aria-label="Search your inventory"
					className="h-10 rounded-full pl-9"
					onChange={(e) => setSearch(e.target.value)}
					placeholder="Search your inventory…"
					value={search}
				/>
			</div>
			<ScrollArea className="h-56 rounded-2xl bg-tint">
				{loading ? (
					<div aria-busy="true" className={GRID}>
						{Array.from({ length: 12 }, (_, n) => `tile-${n}`).map((key) => (
							<Skeleton className="aspect-square rounded-xl" key={key} />
						))}
					</div>
				) : null}
				{error ? (
					<div
						className="flex flex-col items-center gap-2 px-4 py-8 text-center"
						role="alert"
					>
						<p className="font-medium text-sm">Couldn't load your inventory</p>
						<Button onClick={onRetry} size="sm" variant="outline">
							Try again
						</Button>
					</div>
				) : null}
				{entries && filtered.length === 0 ? (
					<p className="px-4 py-8 text-center text-muted-foreground text-sm">
						{entries.length === 0
							? "Your inventory is empty, so there is nothing to sell yet."
							: "No item in your inventory matches this search."}{" "}
						<Link className="underline underline-offset-4" href="/inventory">
							Open inventory
						</Link>
					</p>
				) : null}
				<div className={GRID}>
					{filtered.map((entry) => {
						const isSelected = selectedId === entry.inventoryItemId;
						return (
							<ItemTooltip
								extra={
									entry.favourite ? (
										<p className="text-xs">
											Favourited items cannot be listed.
										</p>
									) : null
								}
								item={entry.item}
								key={entry.inventoryItemId}
								// The tile itself is the tooltip trigger, so the card opens on
								// keyboard focus too; a favourite stays focusable (aria-disabled)
								// so its reason is reachable.
								trigger={
									<button
										aria-describedby={
											entry.favourite ? FAVOURITE_NOTE_ID : undefined
										}
										aria-disabled={entry.favourite || undefined}
										aria-label={`${entry.item.quality} ${plainText(entry.item.name)}`}
										aria-pressed={isSelected}
										className={cn(
											"relative rounded-xl p-1 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring aria-disabled:opacity-40",
											isSelected ? "bg-brand/30" : "hover:bg-tint-strong"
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
								{isSelected ? (
									<span
										aria-hidden="true"
										className="absolute right-0.5 bottom-0.5 flex size-5 items-center justify-center rounded-full bg-brand text-brand-foreground"
									>
										<CheckIcon className="size-3.5" />
									</span>
								) : null}
								{entry.favourite ? (
									<HeartIcon
										aria-hidden="true"
										className="absolute top-1.5 right-1.5 size-3 fill-current"
									/>
								) : null}
							</ItemTooltip>
						);
					})}
				</div>
			</ScrollArea>
			{filtered.some((e) => e.favourite) ? (
				<p className="text-muted-foreground text-xs" id={FAVOURITE_NOTE_ID}>
					Favourited items (
					<HeartIcon
						aria-label="heart"
						className="inline size-3 fill-current align-[-1px]"
					/>
					) cannot be listed. Unfavourite them in your inventory first.
				</p>
			) : null}
		</div>
	);
}
