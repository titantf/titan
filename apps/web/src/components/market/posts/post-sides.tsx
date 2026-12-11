"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";
import { HandshakeIcon } from "lucide-react";
import type { ReactNode } from "react";

import { CreditsIcon, GemsIcon } from "@/components/core/currency-icon";
import { formatCredits, formatNumber } from "@/lib/format";

import { ItemImage, ItemTooltip } from "../item-tile";
import type { MarketItem } from "../types";
import type { TradePost, TradePostWant } from "./types";

const CHIP =
	"inline-flex h-9 items-center gap-1.5 rounded-full bg-background/70 px-3 font-medium text-sm tabular-nums";

export function CreditsChip({ cents }: { cents: number }) {
	return (
		<span className={CHIP}>
			<CreditsIcon className="size-4" />
			{formatCredits(cents)}
			<span className="sr-only"> credits</span>
		</span>
	);
}

export function GemsChip({ gems }: { gems: number }) {
	return (
		<span className={CHIP}>
			<GemsIcon className="size-4" />
			{formatNumber(gems)} {gems === 1 ? "gem" : "gems"}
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
	size = "md",
}: {
	item: MarketItem | null;
	gone?: boolean;
	size?: "md" | "lg";
}) {
	return (
		<ItemTooltip
			extra={
				gone ? <p className="text-xs">No longer has this item.</p> : undefined
			}
			item={item}
			trigger={
				<button
					aria-label={`${item ? `${item.quality} ${plainText(item.name)}` : "Unknown item"}${gone ? ", no longer has this item" : ""}`}
					className="focus-visible:ring-ring relative rounded-md outline-none focus-visible:ring-2"
					type="button"
				/>
			}
		>
			<ItemImage
				className={cn(
					size === "lg" ? "size-16 sm:size-20" : "size-12 sm:size-14",
					gone && "opacity-35 grayscale"
				)}
				item={item}
			/>
			{gone ? (
				<span className="bg-background/85 text-muted-foreground absolute inset-x-0 bottom-0 rounded-b-md py-0.5 text-center text-[10px] font-medium uppercase">
					Gone
				</span>
			) : null}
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
}: {
	label: "Has" | "Wants";
	tone: "has" | "wants";
	children: ReactNode;
	/** Shown when the side has nothing on it (the form's live preview). */
	empty?: string;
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
					<p className="text-muted-foreground py-2 text-sm">{empty}</p>
				) : null}
			</div>
		</section>
	);
}

/** How many tiles a side shows before "+N more" (board rows stay one glance tall). */
const MAX_TILES = 8;

function More({ count }: { count: number }) {
	return count > 0 ? (
		<span className="bg-background/70 text-muted-foreground inline-flex h-9 items-center rounded-full px-3 text-sm tabular-nums">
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
				<PostItemTile item={want.item} key={wantKey(want, i)} size={size} />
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
