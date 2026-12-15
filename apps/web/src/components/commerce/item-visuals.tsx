import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";

import { ItemImg } from "@/components/items/item-image";
import type { PreviewItem } from "@/components/items/preview/preview-data";

import { STATUS_LABEL } from "./format";
import type { OrderStatus } from "./types";

/** Rarity dot + name (shared across packages). */
export { QualityTag } from "@/components/items/item-image";

/** A grid tile's art: under half the phone screen, about 200px from sm up. */
const TILE_SIZES = "(min-width: 640px) 208px, 45vw";

export function ItemImage({
	image,
	name,
	className,
	priority,
	quality,
	type,
	effect,
	preview,
	sizes = TILE_SIZES,
}: {
	image: string;
	name: string;
	/** How wide the art is drawn (<img> `sizes`): a grid tile by default. */
	sizes?: string;
	quality?: string;
	/** Item type and its `effect` function: text items draw their own text. */
	type?: string;
	effect?: string | null;
	className?: string;
	/** First-row tile: eager, high-priority image (see ItemImg). */
	priority?: boolean;
	/** The item behind the picture: opens its preview card (see ItemImg). */
	preview?: PreviewItem | null;
}) {
	return (
		<div
			className={cn(
				"flex aspect-square items-center justify-center overflow-hidden rounded-md bg-muted/40",
				className
			)}
		>
			<ItemImg
				alt={name}
				className="p-2"
				effect={type ? { fn: effect, type } : undefined}
				iconClassName="size-8"
				image={image}
				preview={preview}
				priority={priority}
				quality={quality}
				size={128}
				sizes={sizes}
			/>
		</div>
	);
}

const STATUS_VARIANT: Record<
	OrderStatus,
	"default" | "secondary" | "outline" | "destructive"
> = {
	awaiting_payment: "outline",
	awaiting_trade: "secondary",
	delivered: "default",
	failed: "destructive",
	pending: "secondary",
	refunded: "outline",
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
	return <Badge variant={STATUS_VARIANT[status]}>{STATUS_LABEL[status]}</Badge>;
}
