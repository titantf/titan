"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import { HeartIcon, ShuffleIcon } from "lucide-react";
import type { ReactNode } from "react";
import { PopIcon } from "@/components/core/micro/pop-icon";
import { ItemImg, itemFrame } from "@/components/items/item-image";
import type { PreviewItem } from "@/components/items/preview/preview-data";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";

export interface TileItem {
	description?: string;
	/** Item function: text items draw their own text (effect-art.tsx). */
	function?: string | null;
	image: string;
	/** Item definition id: the preview card reads what the tile lacks. */
	itemId?: string | null;
	level?: number | null;
	levelRange?: PreviewItem["levelRange"];
	limited?: boolean;
	name: string;
	quality: string;
	type?: string | null;
	typeExplanation?: string | null;
}

/** Item image with a placeholder when it is missing or fails to load. */
export function ItemImage({
	src,
	alt,
	className,
	priority,
	item,
	preview,
}: {
	src: string;
	alt: string;
	className?: string;
	/** First-row tile: eager, high-priority image (see ItemImg). */
	priority?: boolean;
	/** The item behind the picture: opens its preview card (see ItemImg). */
	preview?: PreviewItem | false | null;
	/** Type and function: text items draw their own text (effect-art.tsx). */
	item?: {
		function?: string | null;
		type?: string | null;
	} | null;
}) {
	return (
		<ItemImg
			alt={alt}
			className={className}
			effect={item ? { fn: item.function, type: item.type } : undefined}
			image={src}
			preview={preview}
			priority={priority}
		/>
	);
}

/** The preview card's item for a tile. */
export const tilePreview = (item: TileItem, count?: number): PreviewItem => ({
	count: count ?? null,
	description: item.description ?? null,
	function: item.function ?? null,
	image: item.image,
	itemId: item.itemId ?? null,
	level: item.level ?? null,
	levelRange: item.levelRange ?? null,
	limited: item.limited ?? null,
	name: item.name,
	quality: item.quality,
	type: item.type ?? null,
	typeExplanation: item.typeExplanation ?? null,
});

/**
 * Square item tile in the old site's quality frame, with favourite heart and
 * count badge. Its picture opens the item preview card; `tooltip` makes the
 * tile a focus stop even without an action, so the card opens on focus.
 */
export function ItemTile({
	item,
	favourite,
	count,
	missing,
	badge,
	selected,
	size = "md",
	onClick,
	disabled,
	tooltip = true,
	preview = true,
	priority,
}: {
	item: TileItem;
	favourite?: boolean;
	count?: number;
	missing?: boolean;
	badge?: ReactNode;
	selected?: boolean;
	size?: "sm" | "md" | "lg";
	onClick?: () => void;
	disabled?: boolean;
	tooltip?: boolean;
	/** Off where the item is already shown in full next to the tile. */
	preview?: boolean;
	/** First-row tile: eager, high-priority image. */
	priority?: boolean;
}) {
	// A tile without an action and without a tooltip (e.g. inside a link, or a
	// missing card) is a picture, not a button: no no-op Tab stop, no
	// interactive content nested in an <a>.
	const interactive = Boolean(onClick) || tooltip;
	const Tag = interactive ? "button" : "span";
	return (
		<Tag
			aria-label={`${item.quality} ${plainText(item.name)}`}
			className={cn(
				"item-frame group relative flex aspect-square items-center justify-center overflow-hidden p-1.5 disabled:cursor-not-allowed disabled:opacity-50",
				size === "sm" && "size-14",
				size === "md" && "size-20",
				size === "lg" && "size-28",
				missing && "border-dashed opacity-40 grayscale",
				selected &&
					"ring-2 ring-foreground ring-offset-2 ring-offset-background",
				!onClick && "cursor-default"
			)}
			{...(interactive
				? { disabled, onClick, type: "button" as const }
				: { role: "img" })}
			{...itemFrame(missing ? null : item.quality)}
		>
			<ItemImage
				alt={plainText(item.name)}
				item={item}
				preview={preview ? tilePreview(item, count) : false}
				priority={priority}
				src={item.image}
			/>
			{item.limited ? (
				<span className="absolute top-0.5 left-0.5 rounded bg-foreground px-1 font-mono text-[9px] text-background uppercase">
					Ltd
				</span>
			) : null}
			{/* Pops in when favourited from the grid (quick favourite). */}
			<PopIcon
				className="absolute right-1 bottom-1 size-3.5 text-[rgb(235_75_75)]"
				on={Boolean(favourite)}
			>
				{favourite ? <HeartIcon className="size-full fill-current" /> : null}
			</PopIcon>
			{count && count > 1 ? (
				<span className="absolute top-0.5 right-0.5 rounded bg-background/90 px-1 font-mono text-[10px] tabular-nums">
					x{count}
				</span>
			) : null}
			{badge}
		</Tag>
	);
}

/** Tile for the "Random Item" loadout option. */
export function RandomTile({
	onClick,
	size = "md",
}: {
	onClick?: () => void;
	size?: "sm" | "md";
}) {
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<button
						aria-label="Random Item"
						className={cn(
							"flex aspect-square items-center justify-center rounded-md border-2 border-dashed bg-muted/40 hover:bg-muted",
							size === "sm" ? "size-14" : "size-20"
						)}
						onClick={onClick}
						type="button"
					/>
				}
			>
				<ShuffleIcon className="size-6 text-muted-foreground" />
			</TooltipTrigger>
			<TooltipContent className="max-w-64">
				<p className="font-medium">Random Item</p>
				<p className="mt-1 text-muted-foreground text-xs">
					This loadout slot picks one of your favourite items that fit it right
					away, and again every time you connect. You can favourite items from
					your inventory.
				</p>
			</TooltipContent>
		</Tooltip>
	);
}

export function ItemGrid({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<div className={cn("flex flex-wrap gap-2", className)}>{children}</div>
	);
}

export function ItemGridSkeleton({
	count = 24,
	label = "Loading items",
}: {
	count?: number;
	label?: string;
}) {
	return (
		<LoadingPart label={label} loading>
			<ItemGrid>
				{Array.from({ length: count }, (_, i) => (
					<div
						className="size-20 rounded-md"
						// biome-ignore lint/suspicious/noArrayIndexKey: static skeleton
						key={i}
						{...SKULLET_BLOCK}
					/>
				))}
			</ItemGrid>
		</LoadingPart>
	);
}
