"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { withCurrency } from "@/components/core/currency-amount";
import { Credits } from "@/components/core/num";
import { ItemTile } from "@/components/items/item-tile";

import type { Swap } from "./trade-safety";
import type { LiveTradeSession, TradeItem } from "./types";

const TONE = {
	danger: "bg-destructive/10",
	info: "bg-card",
	warn: "bg-warning/10",
} as const;
const ICON_TONE = {
	danger: "text-destructive",
	info: "text-muted-foreground",
	warn: "text-warning",
} as const;

export function Notice({
	children,
	icon: Icon,
	live,
	title,
	tone,
}: {
	children?: ReactNode;
	icon: LucideIcon;
	/** It arrived while the player watched: announce it. */
	live?: boolean;
	title: string;
	tone: keyof typeof TONE;
}) {
	return (
		<div
			className={cn(
				"flex gap-3 rounded-xl px-3 py-2.5 text-sm",
				TONE[tone],
				live && "trade-notice-in"
			)}
			role={live ? "alert" : undefined}
		>
			<Icon
				aria-hidden="true"
				className={cn("mt-0.5 size-4 shrink-0", ICON_TONE[tone])}
			/>
			<div className="min-w-0 flex-1 space-y-1">
				<p className="font-semibold">{withCurrency(title)}</p>
				{children}
			</div>
		</div>
	);
}

export const fullName = (entry: TradeItem | undefined) =>
	entry ? `${entry.item.quality} ${plainText(entry.item.name)}` : "an item";

const SWAP_TEXT = {
	same_name: "Same name, different item.",
	same_picture: "Same picture, different item.",
	similar_name: "The names are almost the same.",
} as const;

export function SwapRow({
	items,
	swap,
}: {
	items: LiveTradeSession["items"];
	swap: Swap;
}) {
	const was = items[swap.removed];
	const now = items[swap.added];
	return (
		<li className="flex flex-wrap items-center gap-x-3 gap-y-1">
			<span className="flex items-center gap-2">
				<ItemTile className="opacity-60" item={was?.item ?? null} size={36} />
				<span className="text-muted-foreground line-through">
					{fullName(was)}
				</span>
			</span>
			<span className="flex items-center gap-2">
				<ArrowRightIcon
					aria-label="was replaced by"
					className="size-4 shrink-0"
				/>
				<ItemTile item={now?.item ?? null} size={36} />
				<span className="font-medium">{fullName(now)}</span>
			</span>
			<span className="basis-full text-muted-foreground text-xs">
				{SWAP_TEXT[swap.reason]}
				{swap.drop === null ? (
					" The new one has no market price."
				) : (
					<>
						{" "}
						The new one is worth about <Credits cents={swap.drop} /> less.
					</>
				)}
			</span>
		</li>
	);
}
