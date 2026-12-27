import { qualityColor } from "@hype/contracts/items";
import { fullNumber } from "@hype/contracts/number-format";
import { PlainTile } from "@hype/site/components/items/plain-tile";
import {
	Popover,
	PopoverContent,
	PopoverDescription,
	PopoverTitle,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { cn } from "cn";

import type { LiveRewardItem } from "../lib/live-events";

/** The item's picture in its rarity frame; nothing without a picture. */
function RewardTile({ item, size }: { item: LiveRewardItem; size: number }) {
	return item.image ? (
		<span className="shrink-0" style={{ width: size }}>
			<PlainTile
				item={{
					fn: "",
					href: "",
					id: "",
					image: item.image,
					// The name stands beside the tile: no second hover text with it.
					name: "",
					quality: item.quality ?? "",
					type: "",
				}}
				size={size}
			/>
		</span>
	) : null;
}

function Quality({ quality }: { quality: string | null }) {
	return quality ? (
		<span className="inline-flex shrink-0 items-center gap-1.5">
			<span
				aria-hidden="true"
				className="inline-block size-2 rounded-full"
				style={{ backgroundColor: qualityColor(quality) }}
			/>
			{quality}
		</span>
	) : null;
}

/**
 * The community goal's reward on Home's goal card (#1113), the site's look
 * (apps/web/src/components/servers/play/live-reward.tsx): the item's catalog
 * art in the launcher's one item tile (#1621), its name and rarity, and the
 * player's own points as a small stat beside it. Pointing at the item, a tap
 * or Enter opens its card. Without the item the name stands alone, without
 * its picture there is none: no placeholder art.
 */
export function LiveReward({
	className,
	item,
	name,
	points,
}: {
	className?: string;
	item: LiveRewardItem | null | undefined;
	/** The reward's name from the feed, when there is no item. */
	name: string;
	/** The player's own points; none when signed out or before the first. */
	points: number | null | undefined;
}) {
	const words = (
		<span className="flex min-w-0 flex-1 flex-col gap-0.5 leading-tight">
			<span className="truncate font-semibold text-sm">
				{item?.name ?? name}
			</span>
			<span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-muted-foreground text-xs">
				{item ? <Quality quality={item.quality} /> : null}
				<span>for everyone who helps</span>
			</span>
		</span>
	);
	return (
		<div className={cn("flex items-center gap-2.5", className)}>
			{item ? (
				<Popover>
					<PopoverTrigger
						className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
						openOnHover
					>
						<RewardTile item={item} size={44} />
						{words}
					</PopoverTrigger>
					<PopoverContent align="start" className="flex-row gap-3 p-3">
						<RewardTile item={item} size={64} />
						<div className="min-w-0 flex-1 space-y-1">
							<PopoverTitle className="font-semibold leading-tight">
								{item.name}
							</PopoverTitle>
							<p className="text-xs">
								<Quality quality={item.quality} />
							</p>
							{item.description ? (
								<PopoverDescription className="text-xs">
									{item.description}
								</PopoverDescription>
							) : null}
						</div>
					</PopoverContent>
				</Popover>
			) : (
				words
			)}
			{points && points > 0 ? (
				<span className="flex shrink-0 flex-col items-end leading-tight">
					<span className="font-bold text-sm tabular-nums">
						{fullNumber(points)}
					</span>
					<span className="text-muted-foreground text-xs">your points</span>
				</span>
			) : null}
		</div>
	);
}
