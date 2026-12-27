"use client";

import type { PlayLiveRewardItem } from "@hype/contracts/play-live";
import { cn } from "@hype/ui/lib/utils";

import { Num } from "@/components/core/num";
import { QualityTag } from "@/components/items/item-image";
import { ItemTile } from "@/components/items/item-tile";

/**
 * The community goal's reward on the "Live now" card (#1113): the item tile
 * of the backpack and the shop (catalog art in its rarity frame; hover, focus
 * or long press opens the item card), its name and rarity, and the viewer's
 * own points as a small stat beside it. Without the catalog item the name
 * stands alone, never a placeholder picture.
 */
export function LiveReward({
	className,
	item,
	name,
	points,
}: {
	className?: string;
	item: PlayLiveRewardItem | null | undefined;
	/** The reward's name from the feed, when there is no item. */
	name: string;
	points: number | undefined;
}) {
	const title = item?.name ?? name;
	return (
		<div className={cn("flex items-center gap-2.5", className)}>
			{item ? <ItemTile item={item} size={44} /> : null}
			<div className="flex min-w-0 flex-1 flex-col gap-0.5 leading-tight">
				<span className="truncate font-semibold text-sm">{title}</span>
				<span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-muted-foreground text-xs">
					{item ? (
						<QualityTag className="shrink-0" quality={item.quality} />
					) : null}
					<span>for everyone who helps</span>
				</span>
			</div>
			{points && points > 0 ? (
				<span className="flex shrink-0 flex-col items-end leading-tight">
					<Num className="font-bold text-sm tabular-nums" value={points} />
					<span className="text-muted-foreground text-xs">your points</span>
				</span>
			) : null}
		</div>
	);
}
