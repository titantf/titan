import { plainText } from "@hype/contracts/colour-codes";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { itemFrame } from "@/components/items/item-image";
import { ItemName } from "@/components/items/item-name";
import { MvmOnlyBadge } from "@/components/items/mvm-only";
import { ItemSoundChip } from "@/components/items/preview/item-sound";
import { fromMarketItem } from "@/components/items/preview/preview-from";
import { canLookOf } from "@/components/paint/paint-look";
import { PaintSwatch } from "@/components/paint/paint-swatch";
import { NewMark } from "@/components/site/new-mark";
import { isSoundItemType } from "@/lib/item-sounds";

import { ItemImage, QualityTag } from "./item-visuals";
import { OwnedChip } from "./owned-count";
import type { ShopItem } from "./types";

/** Grid tile for a store item. `footer` holds the price / action. */
export function ItemCard({
	item,
	onInspect,
	footer,
	className,
	corner,
	isNew = false,
	priority,
}: {
	item: ShopItem;
	/** First-row tile: eager, high-priority image. */
	priority?: boolean;
	onInspect?: () => void;
	footer?: ReactNode;
	className?: string;
	/** Top-left control over the image (e.g. the favourite heart). */
	corner?: ReactNode;
	/** It came since the player's last visit (#1559). */
	isNew?: boolean;
}) {
	// A Paint Can's paint, beside its quality (#1357).
	const paint = canLookOf(item);
	return (
		<div
			className={cn(
				"item-frame group relative flex flex-col gap-2 rounded-lg bg-card p-2",
				className
			)}
			{...itemFrame(item.quality)}
		>
			{corner ? (
				<div className="absolute top-1.5 left-1.5 z-10">{corner}</div>
			) : null}
			{item.sale > 0 ? (
				<Badge className="absolute top-2 right-2 z-10" variant="destructive">
					{Math.round(item.sale * 100)}% OFF
				</Badge>
			) : null}
			<button
				className="flex flex-col gap-2 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
				disabled={!onInspect}
				onClick={onInspect}
				type="button"
			>
				<ItemImage
					className="bg-transparent"
					effect={item.effect}
					framed={false}
					image={item.image}
					name={plainText(item.name)}
					preview={fromMarketItem(item)}
					priority={priority}
					quality={item.quality}
					type={item.type}
				/>
				<div className="min-w-0 space-y-0.5 px-0.5">
					<ItemName
						className="font-medium text-sm"
						lines={2}
						name={item.name}
					/>
					<div className="flex flex-wrap items-center gap-1.5">
						{isNew ? <NewMark /> : null}
						<QualityTag quality={item.quality} />
						{paint ? (
							<PaintSwatch className="size-3.5" spec={paint.spec} />
						) : null}
						<MvmOnlyBadge className="h-4 px-1.5 text-[10px]" item={item} />
					</div>
				</div>
			</button>
			{/* Over the bottom corners of the picture (the square under the
			    card's padding), outside the tile's button. */}
			<div className="pointer-events-none absolute inset-x-2 top-2 z-10 aspect-square">
				<OwnedChip className="absolute bottom-1.5 left-1.5" itemId={item.id} />
				{isSoundItemType(item.type) ? (
					<ItemSoundChip
						className="pointer-events-auto absolute right-1.5 bottom-1.5"
						item={{ function: item.effect, itemId: item.id, type: item.type }}
						name={plainText(item.name)}
					/>
				) : null}
			</div>
			{footer ? <div className="mt-auto">{footer}</div> : null}
		</div>
	);
}
