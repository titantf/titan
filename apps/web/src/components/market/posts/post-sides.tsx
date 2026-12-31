"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { fullCents } from "@hype/contracts/number-format";
import { cn } from "@hype/ui/lib/utils";
import { HandshakeIcon } from "lucide-react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { ItemTile } from "@/components/items/item-tile";
import { KindMark } from "@/components/tf2/outpost/trade-kind";

import type { MarketItem } from "../types";
import { MarketPriceNote, MarketPriceTag } from "./post-price";
import type { MarketPrice, TradePost, TradePostWant } from "./types";

const CHIP =
	"inline-flex h-9 items-center gap-1.5 rounded-full bg-background/70 px-3 font-medium text-sm tabular-nums";

export function CreditsChip({ cents }: { cents: number }) {
	return (
		<span className={CHIP}>
			<CurrencyAmount
				amount={cents}
				currency="credits"
				iconClassName="size-4"
			/>
		</span>
	);
}

export function GemsChip({ gems }: { gems: number }) {
	return (
		<span className={CHIP}>
			<CurrencyAmount amount={gems} currency="gems" iconClassName="size-4" />
		</span>
	);
}

/** "Open to offers": the poster will look at anything. */
export function OffersChip() {
	return (
		<span className={CHIP}>
			<HandshakeIcon aria-hidden="true" className="size-4" />
			Open to offers
		</span>
	);
}

const GONE = {
	label: ", no longer has this item",
	line: "No longer has this item.",
	tag: "Gone",
};
const STOPPED = {
	label: ", can't be traded any more",
	line: "Can't be traded any more.",
	tag: "No trade",
};

/** Why the item is not on offer any more, or null while it is. */
function offReason(gone: boolean, stopped: boolean) {
	if (gone) {
		return GONE;
	}
	return stopped ? STOPPED : null;
}

/**
 * One item in its quality frame, with the name, quality and description on
 * hover or focus. `gone` (the item has left the poster's inventory) and
 * `stopped` (it was switched off for trading) dim the tile and say so in words,
 * never by colour alone.
 */
export function PostItemTile({
	item,
	gone = false,
	price,
	size = "md",
	stopped = false,
}: {
	item: MarketItem | null;
	gone?: boolean;
	/** What it is worth on the Market; no tag while nobody knows. */
	price?: MarketPrice;
	size?: "md" | "lg";
	stopped?: boolean;
}) {
	const off = offReason(gone, stopped);
	const name = item
		? `${item.quality} ${plainText(item.name)}`
		: "Unknown item";
	const worth = price ? `, worth ${fullCents(price.cents)}` : "";
	return (
		<div>
			<div
				className={cn(
					"relative mx-auto",
					size === "lg" ? "w-16 sm:w-20" : "w-12 sm:w-14"
				)}
			>
				<ItemTile
					className={off ? "opacity-35 grayscale" : undefined}
					extra={
						off || price ? (
							<>
								{off ? <p className="text-xs">{off.line}</p> : null}
								{price ? <MarketPriceNote price={price} /> : null}
							</>
						) : undefined
					}
					item={item}
					label={`${name}${worth}${off?.label ?? ""}`}
					size="fill"
					sizes="5rem"
				/>
				{off ? (
					<span className="pointer-events-none absolute inset-x-0 bottom-0 rounded-b-md bg-background/85 py-0.5 text-center font-medium text-[10px] text-muted-foreground">
						{off.tag}
					</span>
				) : null}
				{/* A gift's badge has the same corner. */}
				{off || item?.gift ? null : <KindMark kind="titan" />}
			</div>
			{price ? (
				// The tile's own words say the price.
				<div aria-hidden="true">
					<MarketPriceTag price={price} />
				</div>
			) : null}
		</div>
	);
}

/** How many tiles a side shows before "+N more" (board rows stay one glance tall). */
const MAX_TILES = 8;

function More({ count }: { count: number }) {
	return count > 0 ? (
		<span className="inline-flex h-9 items-center rounded-full bg-background/70 px-3 text-muted-foreground text-sm tabular-nums">
			+{count} more
		</span>
	) : null;
}

/** Says in words which items of the post can't be traded any more. */
function StoppedLine({ items }: { items: TradePost["has"]["items"] }) {
	const stopped = items.filter((entry) => entry.stopped);
	if (stopped.length === 0) {
		return null;
	}
	const names = stopped
		.map(({ item }) => (item ? plainText(item.name) : "Unknown item"))
		.join(", ");
	return (
		<p className="w-full text-sm">
			{items.length === 1
				? stopped[0]?.stopped
				: `Can't be traded any more: ${names}.`}
		</p>
	);
}

export function HasContents({
	has,
	all = false,
	size,
}: {
	has: TradePost["has"];
	/** Show every item (the post's own page) instead of the first 8. */
	all?: boolean;
	size?: "md" | "lg";
}) {
	const shown = all ? has.items : has.items.slice(0, MAX_TILES);
	return (
		<>
			{shown.map((entry) => (
				<PostItemTile
					gone={entry.gone}
					item={entry.item}
					key={entry.inventoryItemId}
					price={entry.marketPrice}
					size={size}
					stopped={Boolean(entry.stopped)}
				/>
			))}
			<More count={has.items.length - shown.length} />
			{has.credits > 0 ? <CreditsChip cents={has.credits} /> : null}
			{has.gems > 0 ? <GemsChip gems={has.gems} /> : null}
			<StoppedLine items={has.items} />
		</>
	);
}

const wantKey = (want: TradePostWant, index: number) =>
	want.kind === "item" ? `item-${want.item?.id ?? index}` : want.kind;

export function WantsContents({
	wants,
	all = false,
	size,
}: {
	wants: TradePostWant[];
	all?: boolean;
	size?: "md" | "lg";
}) {
	const items = wants.filter((w) => w.kind === "item");
	const shown = all ? items : items.slice(0, MAX_TILES);
	const rest = wants.filter((w) => w.kind !== "item");
	return (
		<>
			{shown.map((want, i) => (
				<PostItemTile
					item={want.item}
					key={wantKey(want, i)}
					price={want.marketPrice}
					size={size}
				/>
			))}
			<More count={items.length - shown.length} />
			{rest.map((want) => {
				if (want.kind === "credits") {
					return <CreditsChip cents={want.amount ?? 0} key="credits" />;
				}
				if (want.kind === "gems") {
					return <GemsChip gems={want.amount ?? 0} key="gems" />;
				}
				return <OffersChip key="offers" />;
			})}
		</>
	);
}
