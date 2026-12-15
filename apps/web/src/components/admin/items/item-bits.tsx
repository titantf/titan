"use client";

import { cn } from "@hype/ui/lib/utils";

import { StatusPill } from "@/components/admin/kit/status-pill";
import { ItemImg, itemFrame } from "@/components/items/item-image";
import type { PreviewItem } from "@/components/items/preview/preview-data";

import { percentLabel, priceLabel, stateInfo } from "./items-format";

/** The item's art in its quality frame, as the backpack shows it. */
export function ItemThumb({
	image,
	name,
	quality,
	color,
	className,
	size = 40,
	preview,
}: {
	image: string;
	name: string;
	quality: string;
	/** The item's own colour (name tags and dyes are drawn with it). */
	color?: string | null;
	className?: string;
	size?: number;
	/** The item preview card it opens (see ItemImg); false for none. */
	preview?: PreviewItem | false;
}) {
	return (
		<span
			className={cn(
				"item-frame flex shrink-0 items-center justify-center overflow-hidden rounded-md p-1",
				className
			)}
			{...itemFrame(quality)}
		>
			<ItemImg
				alt={name}
				color={color}
				image={image}
				preview={preview}
				quality={quality}
				size={size}
			/>
		</span>
	);
}

/** Where the item stands for players: in the shop, on sale, hidden, retired. */
export function ItemStatePill({
	item,
	className,
}: {
	item: { sale: number; state: "shop" | "hidden" | "retired" };
	className?: string;
}) {
	const info = stateInfo(item);
	return (
		<StatusPill className={className} dot tone={info.tone}>
			{info.label}
		</StatusPill>
	);
}

/** The price, with the price before the sale struck through beside it. */
export function ItemPrice({
	fn,
	price,
	sale,
	salePrice,
	className,
}: {
	fn: string;
	price: number;
	sale: number;
	salePrice: number;
	className?: string;
}) {
	if (price <= 0) {
		return (
			<span className={cn("text-muted-foreground", className)}>No price</span>
		);
	}
	if (sale <= 0) {
		return (
			<span className={cn("tabular-nums", className)}>
				{priceLabel(price, fn)}
			</span>
		);
	}
	return (
		<span className={cn("tabular-nums", className)}>
			{priceLabel(salePrice, fn)}{" "}
			<s className="text-muted-foreground text-xs">{priceLabel(price, fn)}</s>
			<span className="sr-only"> ({percentLabel(sale)} off)</span>
		</span>
	);
}
