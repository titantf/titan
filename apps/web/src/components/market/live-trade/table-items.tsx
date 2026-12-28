"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { shownCopyName } from "@hype/contracts/shiny";
import { cn } from "@hype/ui/lib/utils";
import { XIcon } from "lucide-react";
import { type CSSProperties, type ReactNode, useRef } from "react";
import {
	CurrencyAmount,
	CurrencyText,
} from "@/components/core/currency-amount";
import { CreditsIcon, GemsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { QualityDot } from "@/components/items/item-image";
import { ItemTile } from "@/components/items/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { PetBrief } from "@/components/pets/pet-brief";
import { moveFocus } from "@/lib/a11y";
import { formatCredits } from "@/lib/format";

import type { SideMarks } from "./table-view";
import type { Offer, TradeItem } from "./types";

const SOURCE_TEXT = {
	listing: "cheapest listing",
	sales: "recent sales",
	shop: "shop price",
} as const;

/** "About $12.46 credits, from recent sales" or "No market price yet". */
export function valueText(entry: TradeItem): string {
	return entry.value === null || entry.valueSource === null
		? "No market price yet"
		: `About ${formatCredits(entry.value, { unit: true })}, from ${SOURCE_TEXT[entry.valueSource]}`;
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
 * off (the viewer's own side); without, a plain tile with its preview card.
 * A ghost is never a button: `removeAt` counts the buttons.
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
	const remove = ghost ? undefined : onRemove;
	const takeOff = remove ? `Take ${name} off the table` : undefined;
	return (
		<li
			className={cn("relative", !ghost && "trade-tile-in")}
			style={{ "--from": mine ? "18px" : "-18px" } as CSSProperties}
		>
			{fresh ? <Mark tone="new">New</Mark> : null}
			{ghost ? <Mark tone="off">Removed</Mark> : null}
			<ItemTile
				badge={
					remove ? (
						<XIcon
							aria-hidden="true"
							className="absolute top-0.5 right-0.5 pointer-coarse:block hidden size-4 rounded-full bg-background p-0.5 group-hover:block group-focus-visible:block"
						/>
					) : null
				}
				className={cn(fresh && "trade-fresh", ghost && "trade-ghost")}
				extra={
					<p className="text-xs opacity-80">
						<CurrencyText>{valueText(entry)}</CurrencyText>
					</p>
				}
				item={entry.item}
				label={ghost ? `${name}, removed` : takeOff}
				onClick={remove}
				size="fill"
				sizes="5rem"
				tooltip={!ghost}
			/>
		</li>
	);
}

function Amount({
	amount,
	currency,
	fresh,
}: {
	amount: number;
	currency: "credits" | "gems";
	fresh: boolean;
}) {
	return (
		<span
			className={cn(
				"relative inline-flex h-9 items-center rounded-md bg-background/70 px-2.5 font-semibold text-sm",
				fresh && "trade-fresh"
			)}
		>
			{fresh ? <Mark tone="new">Changed</Mark> : null}
			<CurrencyAmount
				amount={amount}
				currency={currency}
				iconClassName="size-4"
			/>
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
					amount={offer.credits}
					currency="credits"
					fresh={Boolean(marks?.creditsFresh)}
				/>
			) : null}
			{offer.gems > 0 ? (
				<Amount
					amount={offer.gems}
					currency="gems"
					fresh={Boolean(marks?.gemsFresh)}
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
						<ItemTile item={entry.item} size={40} />
						<div className="min-w-0 flex-1">
							<p className="truncate font-medium text-sm">
								<ColouredText text={shownCopyName(entry.item)} />
							</p>
							<p className="flex items-center gap-1.5 text-muted-foreground text-xs">
								<QualityDot quality={entry.item.quality} />
								{entry.item.quality} {itemTypeName(entry.item.type)}
							</p>
							<PetBrief pet={entry.item.pet} />
						</div>
						<span className="inline-flex shrink-0 items-center gap-1 text-right text-sm tabular-nums">
							{entry.value === null ? (
								<span className="text-muted-foreground text-xs">No price</span>
							) : (
								<Credits cents={entry.value} />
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
					<CurrencyAmount
						amount={offer.credits}
						bare
						className="text-sm"
						currency="credits"
					/>
				</li>
			) : null}
			{offer.gems > 0 ? (
				<li className="flex items-center gap-3 py-1.5">
					<span className="flex size-10 shrink-0 items-center justify-center">
						<GemsIcon className="size-6" />
					</span>
					<span className="flex-1 font-medium text-sm">Gems</span>
					<CurrencyAmount
						amount={offer.gems}
						bare
						className="text-sm"
						currency="gems"
					/>
				</li>
			) : null}
		</ul>
	);
}
