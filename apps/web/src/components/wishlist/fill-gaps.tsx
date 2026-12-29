"use client";

// The empty places of a friend's collection book you can fill (#4987), above
// the items of a section: with a spare copy first, then from the shop.
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useState } from "react";

import type { CollectionItem } from "@/components/inventory/types";
import { QualityTag } from "@/components/items/item-image";
import { ItemName } from "@/components/items/item-name";
import { ItemPicture } from "@/components/items/item-picture";

import { gapWords, sectionGaps } from "./book-wishes";
import { useBookWishes } from "./book-wishes-provider";
import type { WishOption } from "./wish-list";
import { QUALITY_TINT, qualityVar, SpareChip } from "./wish-parts";
import { WishWays } from "./wish-ways";
import type { WishAct } from "./wish-windows";

/** How many show before "Show all". */
const SHOWN = 3;

function GapCard({
	onAct,
	wish,
}: {
	onAct: (act: WishAct) => void;
	wish: WishOption;
}) {
	const { item, mine } = wish;
	return (
		<li
			className="flex overflow-hidden rounded-lg bg-background"
			style={qualityVar(item.quality)}
		>
			<div
				className={cn(
					"grid w-21 shrink-0 place-items-center md:w-24",
					QUALITY_TINT
				)}
			>
				<div className="grid size-18 place-items-center">
					<ItemPicture
						item={{ ...item, itemId: item.id }}
						nameBeside
						size={72}
					/>
				</div>
			</div>
			<div className="flex min-w-0 flex-1 flex-col items-start justify-center gap-1.5 p-3">
				<ItemName className="font-medium text-sm" name={item.name} />
				{mine ? (
					<SpareChip spare={mine.spare} />
				) : (
					<QualityTag quality={item.quality} />
				)}
				<div className="flex w-full">
					{/* One way per card: your spare costs you nothing. */}
					<WishWays
						onAct={onAct}
						size="sm"
						wish={mine ? { ...wish, shop: null } : wish}
					/>
				</div>
			</div>
		</li>
	);
}

export function FillGaps({ items }: { items: readonly CollectionItem[] }) {
	const wishes = useBookWishes();
	const [all, setAll] = useState(false);
	if (wishes?.kind !== "friend") {
		return null;
	}
	const options = sectionGaps(items, wishes.gaps);
	if (options.length === 0) {
		return null;
	}
	const { line, title } = gapWords(options);
	return (
		<div className="space-y-2">
			<p className="flex flex-wrap items-baseline gap-x-2 text-sm">
				<strong className="font-semibold">{title}</strong>
				<span className="text-muted-foreground">{line}</span>
			</p>
			<ul className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
				{(all ? options : options.slice(0, SHOWN)).map((wish) => (
					<GapCard key={wish.item.id} onAct={wishes.onAct} wish={wish} />
				))}
			</ul>
			{all || options.length <= SHOWN ? null : (
				<Button
					className="max-md:h-11 max-md:w-full"
					onClick={() => setAll(true)}
					size="sm"
					variant="ghost"
				>
					Show all {options.length}
				</Button>
			)}
		</div>
	);
}
