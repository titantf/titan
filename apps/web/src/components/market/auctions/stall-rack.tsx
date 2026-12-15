import { cn } from "@hype/ui/lib/utils";
import { GavelIcon, PlusIcon, TagIcon } from "lucide-react";

import { ItemImage } from "@/components/market/item-tile";
import type { MarketItem } from "@/components/market/types";

import type { StallEntry } from "./types";

export const stallItemOf = (entry: StallEntry): MarketItem | null =>
	entry.kind === "auction" ? entry.auction.item : entry.listing.item;
export const stallIdOf = (entry: StallEntry): string =>
	entry.kind === "auction" ? entry.auction.id : entry.listing.id;

/**
 * The stall drawn as shelves on planks: what is listed sits on a slot in its
 * quality frame with a tag (listing) or gavel (auction) mark, a free shelf is
 * a quiet fill, a listing past the stall's size is dimmed. `added` draws that
 * many new shelves after the old ones, planks in the player's accent, dropping
 * in one after another (static under reduced motion): the Shelf Expander
 * dialog shows the stall as it will be. Over the limit the new shelves take
 * listings that are already up. `used` above the known entries (a caller
 * that only has the counts) draws plain filled slots. Decorative: the caller
 * says the same thing in words. Styles: auctions.css.
 */
export function StallRack({
	entries = [],
	used = entries.length,
	total,
	added = 0,
	size = "md",
}: {
	entries?: StallEntry[];
	used?: number;
	total: number;
	added?: number;
	size?: "md" | "sm";
}) {
	// The stall after the expander. Over the limit, the new shelves take
	// listings that were already up, so no free shelf appears.
	const after = total + added;
	const slots = Math.max(after, used);
	const box = size === "sm" ? "size-9" : "size-11 sm:size-12";
	return (
		<div aria-hidden="true" className="flex flex-wrap gap-y-3">
			{Array.from({ length: slots }, (_, i) => {
				const entry = entries[i];
				const isNew = i >= total && i < after;
				const inUse = i < used;
				const Kind = entry?.kind === "auction" ? GavelIcon : TagIcon;
				return (
					<div
						className={cn(
							"stall-slot",
							i >= after && "opacity-50",
							isNew && "stall-slot-new"
						)}
						key={entry ? stallIdOf(entry) : `slot-${i}`}
						style={
							isNew
								? { animationDelay: `${(i - total) * 90 + 220}ms` }
								: undefined
						}
					>
						{entry ? (
							<div className="relative">
								<ItemImage
									className={box}
									item={stallItemOf(entry)}
									preview={false}
								/>
								<span className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-foreground text-background">
									<Kind className="size-2.5" />
								</span>
							</div>
						) : (
							<div
								className={cn(
									"flex items-center justify-center rounded-lg",
									box,
									isNew && "bg-brand/20 text-brand",
									!isNew && inUse && "bg-foreground/30",
									!(isNew || inUse) && "bg-foreground/8"
								)}
							>
								{isNew ? <PlusIcon className="size-4" /> : null}
							</div>
						)}
					</div>
				);
			})}
		</div>
	);
}
