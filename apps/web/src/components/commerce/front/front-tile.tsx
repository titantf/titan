"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";

import { ItemImg, itemFrame, QualityTag } from "@/components/items/item-image";
import { ItemName } from "@/components/items/item-name";
import { ItemSoundChip } from "@/components/items/preview/item-sound";
import { fromMarketItem } from "@/components/items/preview/preview-from";
import { NewMark } from "@/components/site/new-mark";
import { isSoundItemType } from "@/lib/item-sounds";

import type { ShopItem } from "../types";
import { OffBadge, OwnedBadge, TilePrice } from "./tile-parts";

/** Trail pictures are full squares. */
export const artRounding = (type: string) =>
	type.includes("Trail") ? "rounded-xl" : undefined;

/**
 * One small or wide tile: the art on its colour, then name and price. The
 * whole tile opens the item.
 */
export function FrontTile({
	item,
	onInspect,
	className,
	artClassName,
	priceClassName,
	creator,
	isNew = false,
}: {
	item: ShopItem;
	onInspect: (itemId: string) => void;
	className?: string;
	artClassName?: string;
	priceClassName?: string;
	/** Workshop items: who made it, in place of the quality. */
	creator?: string | null;
	/** It came since the player's last visit (#1559). */
	isNew?: boolean;
}) {
	const name = plainText(item.name);
	const open = () => onInspect(item.id);
	return (
		<article
			className={cn(
				"shop-tile relative flex min-w-0 flex-col overflow-hidden rounded-xl bg-card",
				className
			)}
		>
			<div
				className={cn("shop-art relative h-36 shrink-0", artClassName)}
				{...itemFrame(item.quality)}
			>
				<button
					aria-label={`Open ${name}`}
					className="flex size-full items-center justify-center p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
					onClick={open}
					tabIndex={-1}
					type="button"
				>
					<ItemImg
						alt={name}
						className={cn("max-h-32", artRounding(item.type))}
						effect={{ fn: item.effect, type: item.type }}
						image={item.image}
						preview={fromMarketItem(item)}
						quality={item.quality}
						size={128}
					/>
				</button>
				<OffBadge sale={item.sale} />
				<OwnedBadge itemId={item.id} />
				{isSoundItemType(item.type) ? (
					<ItemSoundChip
						className="absolute right-2 bottom-2"
						item={{ function: item.effect, itemId: item.id, type: item.type }}
						name={name}
					/>
				) : null}
			</div>
			<button
				className="flex min-w-0 flex-1 flex-col items-start gap-1 p-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
				onClick={open}
				type="button"
			>
				{isNew ? <NewMark /> : null}
				<ItemName className="font-medium text-sm" lines={2} name={item.name} />
				{creator ? (
					<span className="line-clamp-1 text-muted-foreground text-xs">
						by {creator}
					</span>
				) : (
					<QualityTag quality={item.quality} />
				)}
				<span className="mt-auto pt-1">
					<TilePrice className={priceClassName} item={item} />
				</span>
			</button>
		</article>
	);
}
