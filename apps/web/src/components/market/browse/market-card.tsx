"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { BrowseGroup } from "@hype/contracts/market-browse";
import { BROWSE_SPARK_DAYS } from "@hype/contracts/market-browse-limits";
import { cn } from "@hype/ui/lib/utils";
import { ArrowLeftRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { CreditsIcon } from "@/components/core/currency-icon";
import { ItemImg, itemFrame, QualityTag } from "@/components/items/item-image";
import { fromMarketItem } from "@/components/items/preview/preview-from";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { countLabel, formatCredits } from "@/lib/format";

import { Sparkline } from "./sparkline";

/** Where an item's page is. */
export const itemHref = (itemId: string) => `/market/${itemId}` as Route;

/** The quiet second line: the 24 hour median, else the highest buy order. */
export function secondLine(group: BrowseGroup): string | null {
	if (group.median24h !== null) {
		return `24 hour median ${formatCredits(group.median24h)}`;
	}
	if (group.topOrder !== null) {
		return `Top buy order ${formatCredits(group.topOrder)}`;
	}
	return null;
}

/** "Trade for items": some listing of the item asks for items, not credits. */
export function TradeTag({ className }: { className?: string }) {
	return (
		<span
			className={cn(
				"inline-flex h-5 items-center gap-1 rounded-full bg-background/85 px-1.5 font-medium text-[11px] text-foreground",
				className
			)}
		>
			<ArrowLeftRightIcon aria-hidden="true" className="size-3" />
			Trade for items
		</span>
	);
}

/**
 * One item of the grid: the art large in its quality frame, the name, the
 * lowest price, how many are for sale, the price line of the last days and
 * one quiet line of market data. The whole card is the link to the item.
 */
export function MarketCard({
	group,
	priority,
}: {
	group: BrowseGroup;
	/** First-row card: eager, high-priority image. */
	priority?: boolean;
}) {
	const { item } = group;
	const quiet = secondLine(group);
	return (
		<Link
			className="item-frame group flex h-full flex-col bg-card p-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
			href={itemHref(item.id)}
			prefetch={false}
			{...itemFrame(item.quality)}
		>
			<div className="relative flex aspect-[4/3] items-center justify-center">
				<ItemImg
					alt={plainText(item.name)}
					className="p-2"
					image={item.image}
					preview={fromMarketItem(item)}
					priority={priority}
					quality={item.quality}
					size={160}
				/>
				{group.forItemsCount > 0 ? (
					<TradeTag className="absolute top-0 left-0" />
				) : null}
			</div>
			<div className="min-w-0 space-y-0.5 pt-1">
				<p
					className="truncate font-medium text-sm"
					title={plainText(item.name)}
				>
					<ColouredText text={item.name} />
				</p>
				<QualityTag quality={item.quality} />
			</div>
			<div className="mt-auto flex items-end justify-between gap-2 pt-3">
				<div className="min-w-0">
					<p className="flex items-center gap-1.5 font-display font-extrabold text-2xl uppercase tabular-nums leading-none">
						{group.minPrice === null ? null : (
							<CreditsIcon className="size-6 scale-100" />
						)}
						<span className="truncate">
							{group.minPrice === null
								? "For items"
								: formatCredits(group.minPrice)}
						</span>
					</p>
					<p className="pt-1 text-muted-foreground text-xs">
						{countLabel(group.count, "for sale", "for sale")}
					</p>
				</div>
				<Sparkline days={BROWSE_SPARK_DAYS} values={group.spark} />
			</div>
			{quiet ? (
				<p className="truncate pt-1.5 text-muted-foreground text-xs tabular-nums">
					{quiet}
				</p>
			) : null}
		</Link>
	);
}
