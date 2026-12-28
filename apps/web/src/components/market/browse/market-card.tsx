"use client";

import { plainText, shownName } from "@hype/contracts/colour-codes";
import type { BrowseGroup } from "@hype/contracts/market-browse";
import { BROWSE_SPARK_DAYS } from "@hype/contracts/market-browse-limits";
import { compactNumber } from "@hype/contracts/number-format";
import { SHINY_LABEL } from "@hype/contracts/shiny";
import { cn } from "@hype/ui/lib/utils";
import { ArrowLeftRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { CurrencyText } from "@/components/core/currency-amount";
import { CreditsIcon } from "@/components/core/currency-icon";
import { itemFrame, QualityTag } from "@/components/items/item-image";
import { ItemPicture } from "@/components/items/item-picture";
import { ItemSoundChip } from "@/components/items/preview/item-sound";
import { shownItem } from "@/components/items/preview/preview-from";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { formatCredits } from "@/lib/format";
import { isSoundItemType } from "@/lib/item-sounds";

import { Sparkline } from "./sparkline";

/** Where an item's page is. */
export const itemHref = (itemId: string) => `/market/${itemId}` as Route;

/** The quiet line under the name: 24 hour median, else highest buy order. */
export function secondLine(group: BrowseGroup, t: Translate): string | null {
	if (group.median24h !== null) {
		return t("24 hour median {price}", {
			price: formatCredits(group.median24h, { unit: true }),
		});
	}
	if (group.topOrder !== null) {
		return t("Top buy order {price}", {
			price: formatCredits(group.topOrder, { unit: true }),
		});
	}
	return null;
}

/** "Trade for items": some listing of the item asks for items, not credits. */
export function TradeTag({ className }: { className?: string }) {
	const t = useT();
	return (
		<span
			className={cn(
				"inline-flex h-5 items-center gap-1 rounded-full bg-background/85 px-1.5 font-medium text-[11px] text-foreground",
				className
			)}
		>
			<ArrowLeftRightIcon aria-hidden="true" className="size-3" />
			{t("Trade for items")}
		</span>
	);
}

/**
 * One item of the grid: the art large in its quality frame, the name, one
 * quiet line of market data, the lowest price, how many are for sale and the
 * price line of the last days. The name has two lines: many items of a kind
 * start with the same words. The whole card is the link to the item.
 */
export function MarketCard({
	group,
	priority,
}: {
	group: BrowseGroup;
	/** First-row card: eager, high-priority image. */
	priority?: boolean;
}) {
	const t = useT();
	const { item } = group;
	const quiet = secondLine(group, t);
	const card = (
		<Link
			className="item-frame group flex h-full flex-col bg-card p-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
			href={itemHref(item.id)}
			prefetch={false}
			{...itemFrame(item.quality)}
		>
			<div className="relative flex aspect-[4/3] items-center justify-center">
				<ItemPicture
					className="p-2"
					item={item}
					nameBeside
					priority={priority}
					size={160}
				/>
				{group.forItemsCount > 0 ? (
					<TradeTag className="absolute top-0 left-0" />
				) : null}
			</div>
			<div className="min-w-0 space-y-0.5 pt-1">
				<p
					className="wrap-anywhere line-clamp-2 font-medium text-sm"
					title={plainText(item.name)}
				>
					<ColouredText text={shownName(item)} />
				</p>
				<QualityTag quality={item.quality} />
				{/* Above the price: under it, it lifted the price off its row. */}
				{quiet ? (
					<p className="truncate text-muted-foreground text-xs tabular-nums">
						<CurrencyText>{quiet}</CurrencyText>
					</p>
				) : null}
			</div>
			<div className="mt-auto pt-3">
				<p className="flex items-center gap-1.5 font-display font-extrabold text-2xl uppercase tabular-nums leading-none">
					{group.minPrice === null ? null : (
						<CreditsIcon className="size-6 scale-100" />
					)}
					<span className="truncate">
						{group.minPrice === null
							? t("For items")
							: formatCredits(group.minPrice)}
					</span>
					{group.minPrice === null ? null : (
						<span className="sr-only"> credits</span>
					)}
				</p>
				{/* As high as the trend line, so the prices of a row stay level. */}
				<div className="flex min-h-6 items-center justify-between gap-2 pt-1">
					<p className="min-w-0 text-muted-foreground text-xs">
						{t("{count} for sale", { count: compactNumber(group.count) })}
						{group.shinyCount ? `, ${group.shinyCount} ${SHINY_LABEL}` : null}
					</p>
					<Sparkline days={BROWSE_SPARK_DAYS} values={group.spark} />
				</div>
			</div>
		</Link>
	);
	if (!isSoundItemType(item.type)) {
		return card;
	}
	// A sound item's play button sits over the picture, beside the link.
	return (
		<div className="relative h-full">
			{card}
			<div className="pointer-events-none absolute inset-x-2.5 top-2.5 aspect-[4/3]">
				<ItemSoundChip
					className="pointer-events-auto absolute right-1 bottom-1"
					item={shownItem(item)}
					name={plainText(item.name)}
				/>
			</div>
		</div>
	);
}
