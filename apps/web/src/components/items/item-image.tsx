"use client";

import { cn } from "@hype/ui/lib/utils";
import { PackageIcon } from "lucide-react";
import {
	type CSSProperties,
	type ReactElement,
	useContext,
	useEffect,
	useRef,
	useState,
} from "react";

import { artSources } from "@/lib/art-src";
import { itemImageUrl, normalizeQuality, qualityColor } from "@/lib/items";

import { BrandCard } from "./brand-cards/brand-card";
import { brandCardOf } from "./brand-cards/spec";
import { type EffectItem, EffectItemArt, effectItemOf } from "./effect-art";
import {
	GeneratedItemArt,
	generatedArtKind,
	paintedArt,
} from "./generated-art";
import { InItemHover, ItemHover } from "./preview/item-hover";
import type { PreviewItem } from "./preview/preview-data";

/**
 * Item art with a placeholder icon when the image is missing or fails to
 * load. `image` may be a raw legacy path or an already-resolved URL.
 * Item types that shared one generic picture on the old site (titles, dyes,
 * calls, songs) are drawn from the item's own name and colour instead
 * (generated-art.tsx), and items that had no picture get the new painted art.
 * Text items (titles, tags, messages, Chat Bubbles) are drawn from their own
 * text when `effect` is passed (effect-art.tsx). titan.tf's own cards (the
 * Titan+ Access Pass and the gift cards) are drawn and tilt toward the
 * pointer (brand-cards/).
 * With `preview`, hovering, focusing or long-pressing the picture opens the
 * TF2 style item preview card (preview/item-hover.tsx).
 */
export function ItemImg({
	image,
	alt,
	className,
	iconClassName,
	size = 96,
	sizes,
	priority = false,
	quality,
	color,
	effect,
	preview,
}: {
	image: string | null | undefined;
	alt: string;
	className?: string;
	iconClassName?: string;
	size?: number;
	/**
	 * How wide the picture is drawn when that is not `size` CSS pixels (a
	 * tile that fills a grid column), as an <img> `sizes` value.
	 */
	sizes?: string;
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
	/**
	 * The item behind the picture: opens its preview card. Fields left out
	 * are read from the catalog when `itemId` is set; the picture's own
	 * name, image, quality, colour and function fill in the rest.
	 * Left out, every named picture opens a card from what it knows itself.
	 * `false` (or null) turns the card off: pictures inside the card, inside
	 * a view that already shows the whole item, or in an animation. Inside
	 * another item trigger (a tile that opens the card) it is always off.
	 */
	preview?: PreviewItem | false | null;
}) {
	const art = useItemArt({
		alt,
		className,
		color,
		effect,
		iconClassName,
		image,
		priority,
		quality,
		size,
		sizes,
	});
	const nested = useContext(InItemHover);
	const base = preview ?? (preview === undefined && alt ? { name: alt } : null);
	if (nested || !base) {
		return art;
	}
	return (
		<ItemHover
			item={{
				...base,
				color: base.color ?? color ?? null,
				function: base.function ?? effect?.fn ?? undefined,
				image: base.image ?? image ?? null,
				quality: base.quality ?? quality ?? null,
				type: base.type ?? effect?.type ?? undefined,
			}}
			render={art}
		/>
	);
}

/** The picture element itself (a hook: it remembers a failed load). */
function useItemArt({
	image,
	alt,
	className,
	iconClassName,
	size,
	sizes,
	priority,
	quality,
	color,
	effect,
}: {
	image: string | null | undefined;
	alt: string;
	className?: string;
	iconClassName?: string;
	size: number;
	sizes?: string;
	priority: boolean;
	quality?: string | null;
	color?: string | null;
	effect?: EffectItem;
}): ReactElement {
	const kind = alt ? generatedArtKind(image) : null;
	const src = paintedArt(image, alt) ?? itemImageUrl(image);
	// Legacy art comes resized to WebP (lib/art-src.ts); when that fails the
	// original loads, and when that fails too the placeholder icon shows.
	const [failed, setFailed] = useState<{ src: string; times: number } | null>(
		null
	);
	const tries = failed?.src === src ? failed.times : 0;
	const resized = tries === 0 ? artSources(src, size, sizes) : null;
	const imgRef = useRef<HTMLImageElement>(null);
	// An image in server-rendered HTML can fail before React hydrates and
	// attaches onError; it then stays a broken picture with its alt text.
	// Catch that once mounted: a finished image with no pixels failed.
	useEffect(() => {
		const img = imgRef.current;
		if (img?.complete && img.naturalWidth === 0 && img.currentSrc) {
			setFailed({ src, times: tries + 1 });
		}
	}, [src, tries]);
	const brand = brandCardOf(image, alt, effect?.fn);
	if (brand) {
		return (
			<span className={cn("block size-full", className)}>
				<BrandCard label={alt} spec={brand} />
			</span>
		);
	}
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
	if (tries >= (artSources(src, size) ? 2 : 1)) {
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
			onError={() => setFailed({ src, times: tries + 1 })}
			ref={imgRef}
			sizes={resized?.sizes}
			src={resized?.src ?? src}
			srcSet={resized?.srcSet}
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
