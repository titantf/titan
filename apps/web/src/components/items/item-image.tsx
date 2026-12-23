"use client";

import { isBuildingTitleItemType } from "@hype/contracts/building-titles";
import { itemEffectOf } from "@hype/contracts/item-effects";
import { isTitleItemType } from "@hype/contracts/player-titles";
import { siteFlairOfImage } from "@hype/contracts/site-items";
import { cn } from "@hype/ui/lib/utils";
import { PackageIcon } from "lucide-react";
import dynamic from "next/dynamic";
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

import { isPaintCanType } from "../paint/paint-look";
import { BrandCard } from "./brand-cards/brand-card";
import { brandCardOf } from "./brand-cards/spec";
import {
	type EffectItem,
	EffectItemArt,
	effectItemOf,
	namedEffectArt,
} from "./effect-art";
import {
	GeneratedItemArt,
	generatedArtKind,
	paintedArt,
} from "./generated-art";
import { PaintCanArt } from "./paint-can-art";
import { InItemHover, ItemHover } from "./preview/item-hover";
import type { PreviewItem } from "./preview/preview-data";

// A bounty head (#52) is drawn in 3D, loaded with the first one.
const HeadArt = dynamic(() =>
	import("@/components/bounty-heads/head-art").then((m) => m.HeadArt)
);
// A site look (#933) is drawn by the Flair parts, loaded with the first one.
const SiteLookArt = dynamic(() =>
	import("./site-look-art").then((m) => m.SiteLookArt)
);

/**
 * Item art with a placeholder icon when the image is missing or fails to
 * load. `image` may be a raw legacy path or an already-resolved URL.
 * Item types that shared one generic picture on the old site (titles, dyes,
 * calls, songs) are drawn from the item's own name and colour instead
 * (generated-art.tsx), and items that had no picture get the new painted art.
 * Text items (titles, tags, messages, Chat Bubbles) are drawn from their own
 * text when `effect` or the preview item has it (effect-art.tsx). titan.tf's own cards (the
 * Titan+ Access Pass and the gift cards) are drawn and tilt toward the
 * pointer (brand-cards/). A Paint Can shows its paint in the drawn cans,
 * and a painted name tag or title its paint (#1357: pass the paint's spec as
 * `effect.fn`). A site look is drawn as it is worn (site-look-art.tsx), a
 * Bounty Head with `effect.head` as the head itself (#52).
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
		effect: effect ?? previewEffect(preview),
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

/** The text item behind a preview card, for a picture without `effect`. */
function previewEffect(
	preview: PreviewItem | false | null | undefined
): EffectItem | undefined {
	return preview && (preview.head || itemEffectOf(preview.type))
		? { fn: preview.function, head: preview.head, type: preview.type }
		: undefined;
}

/**
 * Art drawn from the item's own data: a Paint Can in its paint (#1357), a
 * text item's text, a site look as worn, a bounty head. Null for every other item.
 */
function ownArt(
	effect: EffectItem | undefined,
	alt: string,
	image: string | null | undefined,
	quality: string | null | undefined
): ReactElement | null {
	if (effect?.head) {
		return <HeadArt label={alt} look={effect.head} />;
	}
	const look = siteFlairOfImage(image);
	if (look) {
		return <SiteLookArt id={look} name={alt} />;
	}
	if (effect && isPaintCanType(effect.type)) {
		return <PaintCanArt fn={effect.fn} name={alt} />;
	}
	if (effect && effectItemOf(effect)) {
		return <EffectItemArt item={effect} quality={quality} />;
	}
	// The generic tag picture says nothing about a text item: draw its prop.
	return !image || generatedArtKind(image) === "tag"
		? namedEffectArt(alt, quality)
		: null;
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
	// A title is drawn as a tag with its words in its colour (#1171), also
	// before the server has given an old title item its name tag picture; a
	// building title (#1346) too.
	const drawn =
		isTitleItemType(effect?.type) || isBuildingTitleItemType(effect?.type)
			? "tag"
			: generatedArtKind(image);
	const kind = alt ? drawn : null;
	const tagColor = color ?? (kind === "tag" ? effect?.fn : null);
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
			<span className={cn("block size-full select-none", className)}>
				<BrandCard label={alt} spec={brand} />
			</span>
		);
	}
	const own = ownArt(effect, alt, image, quality);
	if (own) {
		return (
			<span className={cn("block size-full select-none", className)}>
				{own}
			</span>
		);
	}
	if (kind) {
		return (
			<span className={cn("block size-full select-none", className)}>
				<GeneratedItemArt
					color={tagColor}
					kind={kind}
					name={alt}
					qualityColor={quality ? qualityColor(quality) : null}
				/>
			</span>
		);
	}
	if (tries >= (artSources(src, size, sizes) ? 2 : 1)) {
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
