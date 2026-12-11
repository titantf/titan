"use client";

import { cn } from "@hype/ui/lib/utils";
import { PackageIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { useState } from "react";

import { itemImageUrl, normalizeQuality, qualityColor } from "@/lib/items";
import type { EffectItem } from "./effect-art";
import { EffectItemArt, effectItemOf } from "./effect-art";
import {
	GeneratedItemArt,
	generatedArtKind,
	paintedArt,
} from "./generated-art";

/**
 * Item art with a placeholder icon when the image is missing or fails to
 * load. `image` may be a raw legacy path or an already-resolved URL.
 * Item types that shared one generic picture on the old site (titles, dyes,
 * calls, songs) are drawn from the item's own name and colour instead
 * (generated-art.tsx), and items that had no picture get the new painted art.
 * Text items (titles, tags, messages, Chat Bubbles) are drawn from their own
 * text when `effect` is passed (effect-art.tsx).
 */
export function ItemImg({
	image,
	alt,
	className,
	iconClassName,
	size = 96,
	priority = false,
	quality,
	color,
	effect,
}: {
	image: string | null | undefined;
	alt: string;
	className?: string;
	iconClassName?: string;
	size?: number;
	/**
	 * Above-the-fold art (the first row of a grid): load eagerly with high
	 * fetch priority. Lazy loading the LCP image delayed it by seconds.
	 */
	priority?: boolean;
	/** Item quality: colours drawn art that carries no colour of its own. */
	quality?: string | null;
	/** The item's own colour (legacy item_function), for drawn titles and dyes. */
	color?: string | null;
	/** Type and function of the item: a text item draws its own text. */
	effect?: EffectItem;
}) {
	const kind = alt ? generatedArtKind(image) : null;
	const src = paintedArt(image, alt) ?? itemImageUrl(image);
	const [failedSrc, setFailedSrc] = useState<string | null>(null);
	if (effect && effectItemOf(effect)) {
		return (
			<span className={cn("block size-full", className)}>
				<EffectItemArt item={effect} />
			</span>
		);
	}
	if (kind) {
		return (
			<span className={cn("block size-full", className)}>
				<GeneratedItemArt
					color={color}
					kind={kind}
					name={alt}
					qualityColor={quality ? qualityColor(quality) : null}
				/>
			</span>
		);
	}
	if (failedSrc === src) {
		return (
			<PackageIcon
				aria-label={alt}
				className={cn("size-1/3 text-muted-foreground", iconClassName)}
				role="img"
			/>
		);
	}
	return (
		// biome-ignore lint/performance/noImgElement: legacy item art is static and served as-is from /assets (no next/image loader)
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: onError is a load event (fallback icon), not a user interaction
		<img
			alt={alt}
			className={cn("size-full object-contain", className)}
			decoding="async"
			fetchPriority={priority ? "high" : undefined}
			height={size}
			loading={priority ? "eager" : "lazy"}
			onError={() => setFailedSrc(src)}
			src={src}
			width={size}
		/>
	);
}

/**
 * The item frame of the old site: no outline, a fade into the quality colour
 * at the bottom and a 2px rule of that colour under it (`.item-frame`,
 * item-frame.css). Spread it on the tile next to the `item-frame` class:
 * `<span className="item-frame …" {...itemFrame(item.quality)} />`.
 * `data-quality` is there for Mythic, whose rule cycles through three colours.
 */
export const itemFrame = (quality: string | null | undefined) => ({
	"data-quality": (normalizeQuality(quality) ?? "Common").toLowerCase(),
	style: { "--q": qualityColor(quality) } as CSSProperties,
});

/** Small rarity dot. */
export function QualityDot({
	quality,
	className,
}: {
	quality: string | null | undefined;
	className?: string;
}) {
	return (
		<span
			aria-hidden
			className={cn("inline-block size-2 shrink-0 rounded-full", className)}
			style={{ backgroundColor: qualityColor(quality) }}
		/>
	);
}

/** Rarity dot + name. */
export function QualityTag({
	quality,
	className,
}: {
	quality: string;
	className?: string;
}) {
	return (
		<span
			className={cn(
				"inline-flex items-center gap-1.5 text-muted-foreground text-xs",
				className
			)}
		>
			<QualityDot quality={quality} />
			{quality}
		</span>
	);
}
