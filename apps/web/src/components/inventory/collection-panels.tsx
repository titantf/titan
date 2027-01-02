"use client";

// The panels of the collection book: one per section, and the weapons kept
// from MvM. Every tile says how many the player has and has ever had (#1666).
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@hype/ui/components/collapsible";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon, StarIcon } from "lucide-react";
import { memo, type ReactNode } from "react";
import { FILL_TILE, ItemGrid, ItemTile } from "@/components/items/item-tile";
import {
	ownershipParts,
	ownershipText,
} from "@/components/items/ownership-line";
import { useGrowingCount } from "@/components/items/picker/use-chunks";
import { TileSound } from "@/components/items/preview/tile-sound";
import {
	AddMissing,
	TileHeart,
	TileLine,
} from "@/components/wishlist/book-wish-parts";
import { FillGaps } from "@/components/wishlist/fill-gaps";
import { formatNumber } from "@/lib/format";

import { AutoSlotButton } from "./auto-slot-button";
import { readyOf } from "./auto-slot-model";
import { completionPercent, formatPercent, percentTone } from "./constants";
import type { CollectionItem, CollectionSection } from "./types";

/** Brings the tile a link asked for into view, once. */
const showTile = (node: HTMLElement | null) =>
	node?.scrollIntoView({ block: "center" });

/**
 * One item of the book. In colour: slotted (owned, on the checklist). Dimmed
 * in its frame: had, but not slotted. Dashed and grey: never had. A slotted
 * one shows what its own copy has: level, effect, paint, name (#1821).
 */
export function BookTile({
	item,
	onSlot,
	onTakeOut,
	wanted = false,
}: {
	item: CollectionItem;
	/** Set in the player's own book: an item in the backpack can go in. */
	onSlot?: (item: CollectionItem) => void;
	/** Set in the player's own book: a slotted item can come out again. */
	onTakeOut?: (item: CollectionItem) => void;
	/** A link opens the book at this item (#1619). */
	wanted?: boolean;
}) {
	const { ownership } = item;
	const past = !item.owned && Boolean(ownership);
	// Nothing to slot in: a press opens the item's card, with how to get it.
	const slot = item.available ? onSlot : undefined;
	const press = item.owned ? onTakeOut : slot;
	return (
		<div className="min-w-0" ref={wanted ? showTile : undefined}>
			<div className="relative">
				<ItemTile
					item={{ ...item, ...item.copy }}
					missing={!(item.owned || past)}
					note={ownership ? ownershipText(ownership) : undefined}
					onClick={press ? () => press(item) : undefined}
					past={past}
					selected={wanted}
					{...FILL_TILE}
				/>
				{item.available ? (
					// Outside the tile: a tile not slotted yet is faded, the mark is not.
					<span
						aria-hidden="true"
						className="pointer-events-none absolute top-0.5 right-0.5 flex size-4 items-center justify-center rounded-full bg-warning font-bold text-[10px] text-background"
					>
						!
					</span>
				) : (
					<TileHeart item={item} />
				)}
				<TileSound
					className="inset-x-0 top-0"
					item={{ itemId: item.itemId, name: item.name, type: item.soundType }}
				/>
			</div>
			<TileLine item={item} />
			{ownership ? (
				// The tile's own label says the same to a screen reader.
				<p
					aria-hidden="true"
					className="mt-1 text-center text-muted-foreground text-xs tabular-nums leading-tight"
				>
					{ownershipParts(ownership).map((part) => (
						<span className="block" key={part}>
							{part}
						</span>
					))}
				</p>
			) : null}
		</div>
	);
}

/** The tiles already there stay as they are when more of them come. */
const GridTile = memo(BookTile);

/**
 * The items of a section, more of them each time their end comes near. All
 * 1,800 name tags at once held a weak phone for three seconds (#5064).
 */
export function BookGrid({
	items,
	onSlot,
	onTakeOut,
	wanted = null,
}: {
	items: readonly CollectionItem[];
	onSlot?: (item: CollectionItem) => void;
	onTakeOut?: (item: CollectionItem) => void;
	/** The item a link opens the book at: drawn from the start. */
	wanted?: string | null;
}) {
	const { drawn, end, more } = useGrowingCount<HTMLDivElement>(
		items.length,
		items.findIndex((item) => item.itemId === wanted) + 1
	);
	return (
		<div>
			<ItemGrid fill>
				{items.slice(0, drawn).map((item) => (
					<GridTile
						item={item}
						key={item.itemId}
						onSlot={onSlot}
						onTakeOut={onTakeOut}
						wanted={item.itemId === wanted}
					/>
				))}
			</ItemGrid>
			{more ? <div aria-hidden="true" className="h-px" ref={end} /> : null}
		</div>
	);
}

function BookPanel({
	action,
	aside,
	children,
	note,
	open = false,
	subtitle,
	title,
}: {
	/** What stands above the items. */
	action?: ReactNode;
	/** The counts at the end of the heading. */
	aside: ReactNode;
	children: ReactNode;
	note?: string;
	/** Starts open: for a link to an item in it, or a filter that found some. */
	open?: boolean;
	subtitle?: string;
	title: string;
}) {
	return (
		<Collapsible className="rounded-lg bg-tint" defaultOpen={open}>
			<CollapsibleTrigger className="group flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/50">
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-2 font-medium text-sm">
						{title}
						{note ? (
							<Tooltip>
								<TooltipTrigger
									render={<span className="inline-flex text-warning" />}
								>
									<StarIcon className="size-3.5 fill-current" />
								</TooltipTrigger>
								<TooltipContent className="max-w-64">{note}</TooltipContent>
							</Tooltip>
						) : null}
					</div>
					{subtitle ? (
						<div className="text-muted-foreground text-xs">{subtitle}</div>
					) : null}
				</div>
				{aside}
				<ChevronDownIcon className="size-4 text-muted-foreground transition group-data-panel-open:rotate-180" />
			</CollapsibleTrigger>
			<CollapsibleContent className="space-y-3 border-t p-3">
				{action}
				{children}
			</CollapsibleContent>
		</Collapsible>
	);
}

export function SectionPanel({
	section,
	canSlot,
	filtering = false,
	items,
	onAutoSlot,
	onSlot,
	onTakeOut,
	open = false,
	wanted,
}: {
	section: CollectionSection;
	canSlot: boolean;
	/** A filter is on: the heading also says how many of it passed. */
	filtering?: boolean;
	/** The items to show, of all of `section`'s. */
	items: CollectionItem[];
	/** Opens Auto slot (#1772) with this section chosen. */
	onAutoSlot: () => void;
	onSlot: (item: CollectionItem) => void;
	onTakeOut: (item: CollectionItem) => void;
	open?: boolean;
	/** The item a link opens this section at. */
	wanted: string | null;
}) {
	const percent = completionPercent(section.count, section.total);
	const ready = canSlot && readyOf(section).length > 0;
	return (
		<BookPanel
			action={
				<>
					<div className="flex flex-wrap gap-2 empty:hidden">
						{ready ? (
							<AutoSlotButton onClick={onAutoSlot} section={section.title} />
						) : null}
						<AddMissing items={section.items} section={section.key} />
					</div>
					<FillGaps items={section.items} />
				</>
			}
			aside={
				<>
					{/* One above the other on a phone, so the name keeps its room. */}
					<span className="flex shrink-0 flex-col items-end gap-x-3 text-xs tabular-nums sm:flex-row sm:items-center">
						{filtering ? <span>{formatNumber(items.length)} found</span> : null}
						<span className="font-mono text-muted-foreground">
							{section.count}/{section.total}
						</span>
					</span>
					<Tooltip>
						<TooltipTrigger
							render={
								<span
									className={cn(
										"w-16 text-right font-mono text-xs tabular-nums",
										percentTone(percent)
									)}
								/>
							}
						>
							{formatPercent(percent)}
						</TooltipTrigger>
						<TooltipContent>
							{section.total - section.count} Remaining
						</TooltipContent>
					</Tooltip>
				</>
			}
			note={section.note}
			open={open || wanted !== null}
			subtitle={section.subtitle}
			title={section.title}
		>
			<BookGrid
				items={items}
				onSlot={canSlot ? onSlot : undefined}
				onTakeOut={canSlot ? onTakeOut : undefined}
				wanted={wanted}
			/>
		</BookPanel>
	);
}

/** The weapons kept from MvM the player has or had, broken ones counted. */
export function WeaponsPanel({
	items,
	open = false,
	weapons,
}: {
	/** The weapons to show, of all of `weapons`. */
	items: CollectionItem[];
	open?: boolean;
	weapons: CollectionItem[];
}) {
	if (items.length === 0) {
		return null;
	}
	const sum = (key: "broken" | "total") =>
		weapons.reduce((n, item) => n + (item.ownership?.[key] ?? 0), 0);
	const broken = sum("broken");
	return (
		<BookPanel
			aside={
				<span className="font-mono text-muted-foreground text-xs tabular-nums">
					{formatNumber(sum("total"))} total
					{broken > 0 ? `, ${formatNumber(broken)} broke` : null}
				</span>
			}
			open={open}
			subtitle="Weapons from the Titan inventory. They don't count toward the percentage."
			title="Titan Weapons"
		>
			<BookGrid items={items} />
		</BookPanel>
	);
}
