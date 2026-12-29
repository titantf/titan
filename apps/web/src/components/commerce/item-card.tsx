import { plainText, shownName } from "@hype/contracts/colour-codes";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { itemFrame } from "@/components/items/item-image";
import { ItemName } from "@/components/items/item-name";
import { SoldThisWeek } from "@/components/items/item-numbers";
import { ItemPicture } from "@/components/items/item-picture";
import { MvmOnlyBadge } from "@/components/items/mvm-only";
import { ItemSoundChip } from "@/components/items/preview/item-sound";
import { canLookOf } from "@/components/paint/paint-look";
import { PaintSwatch } from "@/components/paint/paint-swatch";
import { NewMark } from "@/components/site/new-mark";
import { PoseTile, poseOfImage } from "@/components/wardrobe/pose-tile";
import { isSoundItemType } from "@/lib/item-sounds";

import { QualityTag } from "./item-visuals";
import { OwnedChip } from "./owned-count";
import { SaleRuleBadges } from "./sale-rules";
import type { ShopItem } from "./types";

/** A grid tile's art: under half the phone screen, about 200px from sm up. */
const TILE_SIZES = "(min-width: 640px) 208px, 45vw";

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
	/** Top-left control over the image (e.g. the heart of the wishlist). */
	corner?: ReactNode;
	/** It came since the player's last visit (#1559). */
	isNew?: boolean;
}) {
	// A Paint Can's paint, beside its quality (#1357).
	const paint = canLookOf(item);
	const pose = poseOfImage(item.image);
	const name = plainText(item.name);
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
				<div className="flex aspect-square items-center justify-center overflow-hidden rounded-md">
					<ItemPicture
						className={pose ? "p-0.5" : "p-2"}
						drawn={
							pose ? (
								<PoseTile
									id={pose}
									image={item.image}
									label={name}
									size="large"
								/>
							) : null
						}
						item={item}
						nameBeside
						priority={priority}
						size={128}
						sizes={TILE_SIZES}
					/>
				</div>
				<div className="min-w-0 space-y-0.5 px-0.5">
					<ItemName
						className="font-medium text-sm"
						lines={2}
						name={shownName(item)}
					/>
					<div className="flex flex-wrap items-center gap-1.5">
						{isNew ? <NewMark /> : null}
						<QualityTag quality={item.quality} />
						{paint ? (
							<PaintSwatch className="size-3.5" spec={paint.spec} />
						) : null}
						<MvmOnlyBadge className="h-4 px-1.5 text-[10px]" item={item} />
						<SaleRuleBadges rules={item.saleRules} small />
					</div>
					<SoldThisWeek sold={item.soldThisWeek} />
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
						name={name}
					/>
				) : null}
			</div>
			{footer ? <div className="mt-auto">{footer}</div> : null}
		</div>
	);
}
