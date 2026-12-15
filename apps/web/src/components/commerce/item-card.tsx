import { plainText } from "@hype/contracts/colour-codes";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { itemFrame } from "@/components/items/item-image";
import { fromMarketItem } from "@/components/items/preview/preview-from";
import { ColouredText } from "@/components/name-tags/coloured-text";

import { ItemImage, QualityTag } from "./item-visuals";
import type { ShopItem } from "./types";

/** Grid tile for a store item. `footer` holds the price / action. */
export function ItemCard({
	item,
	onInspect,
	footer,
	className,
	corner,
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
}) {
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
					image={item.image}
					name={plainText(item.name)}
					preview={fromMarketItem(item)}
					priority={priority}
					quality={item.quality}
					type={item.type}
				/>
				<div className="min-w-0 space-y-0.5 px-0.5">
					<p className="truncate font-medium text-sm">
						<ColouredText text={item.name} />
					</p>
					<QualityTag quality={item.quality} />
				</div>
			</button>
			{footer ? <div className="mt-auto">{footer}</div> : null}
		</div>
	);
}
