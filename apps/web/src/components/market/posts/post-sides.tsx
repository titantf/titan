"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { fullCents } from "@hype/contracts/number-format";
import { cn } from "@hype/ui/lib/utils";
import { HandshakeIcon } from "lucide-react";
import type { ReactNode } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { KindMark } from "@/components/tf2/outpost/trade-kind";

import { ItemImage, ItemTooltip } from "../item-tile";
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

/**
 * One item in its quality frame, with the name, quality and description on
 * hover or focus. `gone` dims the tile and says so in words (never by colour
 * alone): the item has left the poster's inventory.
 */
export function PostItemTile({
	item,
	gone = false,
	price,
	size = "md",
}: {
	item: MarketItem | null;
	gone?: boolean;
	/** What it is worth on the Market; no tag while nobody knows. */
	price?: MarketPrice;
	size?: "md" | "lg";
}) {
	const name = item
		? `${item.quality} ${plainText(item.name)}`
		: "Unknown item";
	const worth = price ? `, worth ${fullCents(price.cents)}` : "";
	return (
		<ItemTooltip
			extra={
				gone || price ? (
					<>
						{gone ? <p className="text-xs">No longer has this item.</p> : null}
						{price ? <MarketPriceNote price={price} /> : null}
					</>
				) : undefined
			}
			item={item}
			trigger={
				<button
					aria-label={`${name}${worth}${gone ? ", no longer has this item" : ""}`}
					className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
					type="button"
				/>
			}
		>
			<div className="relative mx-auto w-fit">
				<ItemImage
					className={cn(
						size === "lg" ? "size-16 sm:size-20" : "size-12 sm:size-14",
						gone && "opacity-35 grayscale"
					)}
					item={item}
				/>
				{gone ? (
					<span className="absolute inset-x-0 bottom-0 rounded-b-md bg-background/85 py-0.5 text-center font-medium text-[10px] text-muted-foreground uppercase">
						Gone
					</span>
				) : (
					<KindMark kind="titan" />
				)}
			</div>
			{price ? <MarketPriceTag price={price} /> : null}
		</ItemTooltip>
	);
}

const sideLabel =
	"font-display font-extrabold text-muted-foreground text-xs uppercase tracking-wide";

/** One half of a trade post: a label and what is on that side. */
export function PostSide({
	label,
	tone,
	children,
	empty,
	total,
}: {
	label: "Has" | "Wants";
	tone: "has" | "wants";
	children: ReactNode;
	/** Shown when the side has nothing on it (the form's live preview). */
	empty?: string;
	/** What the side comes to, under its items. */
	total?: ReactNode;
}) {
	return (
		<section
			aria-label={label}
			className={cn(
				"min-w-0 flex-1 space-y-2 rounded-lg p-3",
				tone === "has" ? "bg-tint" : "bg-brand/10"
			)}
		>
			{/* The section carries the name for screen readers; this is its visible label. */}
			<p aria-hidden="true" className={sideLabel}>
				{label}
			</p>
			<div className="flex flex-wrap items-center gap-1.5">
				{children}
				{empty ? (
					<p className="py-2 text-muted-foreground text-sm">{empty}</p>
				) : null}
			</div>
			{total}
		</section>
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
				/>
			))}
			<More count={has.items.length - shown.length} />
			{has.credits > 0 ? <CreditsChip cents={has.credits} /> : null}
			{has.gems > 0 ? <GemsChip gems={has.gems} /> : null}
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
