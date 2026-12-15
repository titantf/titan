"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";
import { XIcon } from "lucide-react";
import { type CSSProperties, type ReactNode, useRef } from "react";
import { CreditsIcon, GemsIcon } from "@/components/core/currency-icon";
import { Credits, Num } from "@/components/core/num";
import { QualityDot } from "@/components/items/item-image";
import { ItemImage, ItemTooltip } from "@/components/market/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { moveFocus } from "@/lib/a11y";
import { formatCredits, formatNumber } from "@/lib/format";

import type { SideMarks } from "./table-view";
import type { Offer, TradeItem } from "./types";

const SOURCE_TEXT = {
	listing: "cheapest listing",
	sales: "recent sales",
	shop: "shop price",
} as const;

/** "About $12.46, from recent sales" or "No market price yet". */
export function valueText(entry: TradeItem): string {
	return entry.value === null || entry.valueSource === null
		? "No market price yet"
		: `About ${formatCredits(entry.value)}, from ${SOURCE_TEXT[entry.valueSource]}`;
}

/** The small word on a tile that just changed: never colour alone. */
function Mark({
	children,
	tone,
}: {
	children: ReactNode;
	tone: "new" | "off";
}) {
	return (
		<span
			className={cn(
				"pointer-events-none absolute -top-1.5 -left-1 z-10 rounded px-1 font-semibold text-[10px] leading-4",
				tone === "new" ? "trade-team-fill" : "bg-foreground text-background"
			)}
		>
			{children}
		</span>
	);
}

/**
 * One item on the table. With `onRemove` it is a button that takes the item
 * off (the viewer's own side); without, a plain tile with its hover card.
 */
function TableTile({
	entry,
	fresh,
	ghost,
	mine,
	onRemove,
}: {
	entry: TradeItem;
	fresh: boolean;
	ghost?: boolean;
	mine: boolean;
	onRemove?: () => void;
}) {
	const name = `${entry.item.quality} ${plainText(entry.item.name)}`;
	const art = (
		<ItemImage
			className={cn("w-full", fresh && "trade-fresh", ghost && "trade-ghost")}
			item={entry.item}
		/>
	);
	const extra = <p className="text-xs opacity-80">{valueText(entry)}</p>;
	const spoken = ghost ? `${name}, removed` : name;
	return (
		<li
			className={cn("relative", !ghost && "trade-tile-in")}
			style={{ "--from": mine ? "18px" : "-18px" } as CSSProperties}
		>
			{fresh ? <Mark tone="new">New</Mark> : null}
			{ghost ? <Mark tone="off">Removed</Mark> : null}
			{onRemove && !ghost ? (
				<ItemTooltip
					extra={extra}
					item={entry.item}
					trigger={
						<button
							aria-label={`Take ${name} off the table`}
							className="group relative block w-full rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
							onClick={onRemove}
							type="button"
						/>
					}
				>
					{art}
					<XIcon
						aria-hidden="true"
						className="absolute top-0.5 right-0.5 hidden size-4 rounded-full bg-background p-0.5 group-hover:block group-focus-visible:block"
					/>
				</ItemTooltip>
			) : (
				<ItemTooltip extra={extra} item={entry.item}>
					{art}
					<span className="sr-only">{spoken}</span>
				</ItemTooltip>
			)}
		</li>
	);
}

function Amount({
	fresh,
	icon,
	label,
}: {
	fresh: boolean;
	icon: ReactNode;
	label: string;
}) {
	return (
		<span
			className={cn(
				"relative inline-flex h-9 items-center gap-1.5 rounded-md bg-background/70 px-2.5 font-semibold text-sm tabular-nums",
				fresh && "trade-fresh"
			)}
		>
			{fresh ? <Mark tone="new">Changed</Mark> : null}
			{icon}
			{label}
		</span>
	);
}

/** Credits and gems on a side, as chips. Nothing when both are zero. */
export function OfferAmounts({
	marks,
	offer,
}: {
	marks?: SideMarks;
	offer: Offer;
}) {
	if (offer.credits <= 0 && offer.gems <= 0) {
		return null;
	}
	return (
		<div className="flex flex-wrap gap-2">
			{offer.credits > 0 ? (
				<Amount
					fresh={Boolean(marks?.creditsFresh)}
					icon={<CreditsIcon />}
					label={formatCredits(offer.credits, { unit: true })}
				/>
			) : null}
			{offer.gems > 0 ? (
				<Amount
					fresh={Boolean(marks?.gemsFresh)}
					icon={<GemsIcon />}
					label={`${formatNumber(offer.gems)} Gems`}
				/>
			) : null}
		</div>
	);
}

/** The items of one side as tiles: what is there, then what just left. */
export function OfferTiles({
	items,
	marks,
	mine,
	offer,
	onRemove,
}: {
	items: Record<string, TradeItem | undefined>;
	marks: SideMarks;
	mine: boolean;
	offer: Offer;
	onRemove?: (id: string) => void;
}) {
	const listRef = useRef<HTMLUListElement>(null);
	const shown = [
		...offer.items.map((id) => ({ ghost: false, id })),
		...marks.ghosts.map((id) => ({ ghost: true, id })),
	];
	if (shown.length === 0) {
		return null;
	}
	// The pressed tile turns into a "Removed" ghost: focus moves to the next
	// tile, or to the side itself, instead of dropping to <body>.
	const removeAt = (id: string, index: number) => {
		onRemove?.(id);
		moveFocus(() => {
			const tiles = listRef.current?.querySelectorAll<HTMLElement>("button");
			return (
				tiles?.[index] ??
				tiles?.[index - 1] ??
				listRef.current?.closest<HTMLElement>("section")
			);
		});
	};
	return (
		<ul
			className="grid grid-cols-[repeat(auto-fill,minmax(3rem,1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(3.75rem,1fr))]"
			ref={listRef}
		>
			{shown.map(({ ghost, id }, index) => {
				const entry = items[id];
				return entry ? (
					<TableTile
						entry={entry}
						fresh={!ghost && marks.fresh.includes(id)}
						ghost={ghost}
						key={`${ghost ? "off" : "on"}-${id}`}
						mine={mine}
						onRemove={onRemove ? () => removeAt(id, index) : undefined}
					/>
				) : null;
			})}
		</ul>
	);
}

/**
 * The items of one side as named rows, for the final review: quality and
 * name in words, so two look-alikes cannot be mistaken for each other.
 */
export function OfferRows({
	items,
	offer,
}: {
	items: Record<string, TradeItem | undefined>;
	offer: Offer;
}) {
	return (
		<ul className="divide-y divide-foreground/10">
			{offer.items.map((id) => {
				const entry = items[id];
				return entry ? (
					<li className="flex items-center gap-3 py-1.5" key={id}>
						<ItemImage className="size-10 shrink-0" item={entry.item} />
						<div className="min-w-0 flex-1">
							<p className="truncate font-medium text-sm">
								<ColouredText text={entry.item.name} />
							</p>
							<p className="flex items-center gap-1.5 text-muted-foreground text-xs">
								<QualityDot quality={entry.item.quality} />
								{entry.item.quality} {entry.item.type}
							</p>
						</div>
						<span className="inline-flex shrink-0 items-center gap-1 text-right text-sm tabular-nums">
							{entry.value === null ? (
								<span className="text-muted-foreground text-xs">No price</span>
							) : (
								<>
									<CreditsIcon className="size-3.5" />
									<Credits cents={entry.value} />
								</>
							)}
						</span>
					</li>
				) : null;
			})}
			{offer.credits > 0 ? (
				<li className="flex items-center gap-3 py-1.5">
					<span className="flex size-10 shrink-0 items-center justify-center">
						<CreditsIcon className="size-6" />
					</span>
					<span className="flex-1 font-medium text-sm">Credits</span>
					<span className="text-sm tabular-nums">
						<Credits cents={offer.credits} />
					</span>
				</li>
			) : null}
			{offer.gems > 0 ? (
				<li className="flex items-center gap-3 py-1.5">
					<span className="flex size-10 shrink-0 items-center justify-center">
						<GemsIcon className="size-6" />
					</span>
					<span className="flex-1 font-medium text-sm">
						<Num value={offer.gems} /> Gems
					</span>
				</li>
			) : null}
		</ul>
	);
}
