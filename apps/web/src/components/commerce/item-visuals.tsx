import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";

import { ItemImg } from "@/components/items/item-image";

import { STATUS_LABEL } from "./format";
import type { OrderStatus } from "./types";

/** Rarity dot + name (shared across packages). */
export { QualityTag } from "@/components/items/item-image";

export function ItemImage({
	image,
	name,
	className,
	priority,
	quality,
	type,
	effect,
}: {
	image: string;
	name: string;
	quality?: string;
	/** Item type and its `effect` function: text items draw their own text. */
	type?: string;
	effect?: string | null;
	className?: string;
	/** First-row tile: eager, high-priority image (see ItemImg). */
	priority?: boolean;
}) {
	return (
		<div
			className={cn(
				"bg-muted/40 flex aspect-square items-center justify-center overflow-hidden rounded-md",
				className
			)}
		>
			<ItemImg
				alt={name}
				className="p-2"
				effect={type ? { fn: effect, type } : undefined}
				iconClassName="size-8"
				image={image}
				priority={priority}
				quality={quality}
				size={128}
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
