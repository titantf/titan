"use client";

import {
	chemistrySetOf,
	generatedArtKind,
	itemArtKind,
	paintedArt,
} from "@hype/contracts/item-art";
import { itemEffectOf } from "@hype/contracts/item-effects";
import { isTintedItemType, parsePaintSpec } from "@hype/contracts/item-paint";
import { PET_ITEM_TYPE } from "@hype/contracts/pets";
import { siteFlairOfImage } from "@hype/contracts/site-items";
import type { UnusualEffectView } from "@hype/contracts/unusual-effects";
import { tf2WardrobeOfImage } from "@hype/contracts/wardrobe-tf2";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import {
	type CSSProperties,
	lazy,
	type ReactElement,
	Suspense,
	useContext,
	useEffect,
	useRef,
	useState,
} from "react";

import { useIsSample } from "@/components/site/skullet";
import { itemPictureSrc } from "@/lib/art-src";
import { shineRef } from "@/lib/item-shine";
import { itemImageUrl, normalizeQuality, qualityColor } from "@/lib/items";

import { isPaintCanType } from "../paint/paint-look";
import { brandPicture } from "./brand-cards/brand-picture";
import { brandCardOf, cardStill } from "./brand-cards/spec";
import {
	type EffectItem,
	EffectItemArt,
	effectItemOf,
	namedEffectArt,
} from "./effect-art";
import { EarlyDrawnArt, GeneratedItemArt } from "./generated-art";
import { itemPhoto } from "./item-photo";
import { noPicture } from "./no-picture";
import { PaintCanArt } from "./paint-can-art";
import { InItemHover, ItemHover } from "./preview/item-hover";
import type { ShownItem } from "./preview/preview-data";
import { tagColours } from "./preview/tag-colours";

// These three load with the first one of their kind. `dynamic` alone puts no
// boundary around them, and React would hide all of the page up to the next one
// meanwhile (#2081): draw them only inside <Suspense>.
// A bounty head (#52) is drawn in 3D.
const HeadArt = dynamic(() =>
	import("@/components/bounty-heads/head-art").then((m) => m.HeadArt)
);
// A site look (#933) is drawn by the Flair parts.
const SiteLookArt = dynamic(() =>
	import("./site-look-art").then((m) => m.SiteLookArt)
);
// One of TF2's own effects or stances (#1888).
const LookImage = dynamic(() =>
	import("@/components/wardrobe/look-image").then((m) => m.LookImage)
);

// The paint of a trail or backbling (#309), loaded with the first painted one:
// until then the picture shows its own colours.
const PaintTint = lazy(() =>
	import("./paint-tint").then((m) => ({ default: m.PaintTint }))
);

// The flask on the picture of a Chemistry Set, loaded with the first set.
const Flask = lazy(() =>
	import("@/components/chemistry/flask").then((m) => ({ default: m.Flask }))
);

/**
 * Item art, with the default picture (no-picture.tsx) when the image is missing
 * or fails to load. `image` may be a raw legacy path or an already-resolved URL.
 * Item types that shared one generic picture on the old site (titles, dyes,
 * calls, songs) are drawn from the item's own name and colour instead
 * (generated-art.tsx), and items that had no picture get the new painted art.
 * Text items (titles, tags, messages, Chat Bubbles) are drawn from their own
 * text when `effect` or the preview item has it (effect-art.tsx). titan.tf's own cards (the
 * Titan+ Access Pass and the gift cards) are drawn and tilt toward the
 * pointer (brand-cards/). A Paint Can shows its paint in the drawn cans,
 * and a painted name tag or title its paint (#1357: pass the paint's spec as
 * `effect.fn`); a painted trail or backbling is its picture tinted (#309,
 * paint-tint.tsx). A site look is drawn as it is worn (site-look-art.tsx), a
 * Bounty Head with `effect.head` as the head itself (#52). An item that is a
 * currency (Credits, Gems) is the 3D coin: it turns under the mouse, or all the
 * time with `turning`. A Chemistry Set has the picture of the item it makes, so
 * a flask in the set's rarity stands in its corner: the two are not the same item.
 * `preview` says which item it is: hovering, focusing or long-pressing the
 * picture opens the TF2 style item preview card (preview/item-hover.tsx).
 */
export function ItemImg({
	image,
	alt,
	className,
	size = 96,
	sizes,
	priority = false,
	quality,
	color,
	drawn,
	effect,
	preview,
	turning,
}: {
	image: string | null | undefined;
	alt: string;
	className?: string;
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
	/** Shown in place of the picture: a pose that moves on a shop card. */
	drawn?: ReactElement | null;
	/** Type and function of the item: a text item draws its own text. */
	effect?: EffectItem;
	/**
	 * The item behind the picture, with its id: opens its preview card. Fields
	 * left out are read from the catalog; the picture's own image, quality,
	 * colour and function fill in the rest. Required (#1621), so no picture
	 * opens a card that knows only a name (see preview-from.ts for the item).
	 * `false` (or null) turns the card off: pictures inside the card, inside
	 * a view that already shows the whole item, or in an animation. Inside
	 * another item trigger (a tile that opens the card) it is always off.
	 */
	preview: ShownItem | false | null;
	/** The one large picture of an item's own window or page: a coin turns. */
	turning?: boolean;
}) {
	const set = chemistrySetOf(alt || (preview ? preview.name : ""));
	// Nobody sees a loading sample's picture: it must not go before the page's
	// own style sheet and font (#1459).
	const isSample = useIsSample();
	const picture = useItemArt({
		alt,
		className: set ? undefined : className,
		color: color ?? (preview ? tagColours(preview) : undefined),
		drawn,
		effect: effect ?? previewEffect(preview),
		image,
		priority: priority && !isSample,
		quality,
		size,
		sizes,
		turning,
	});
	const art = set ? (
		<span className={cn("relative block size-full select-none", className)}>
			{picture}
			<span className="pointer-events-none absolute right-0 bottom-0 w-[30%] drop-shadow-md">
				<Suspense>
					<Flask added={2} needed={3} rarity={set.rarity} />
				</Suspense>
			</span>
		</span>
	) : (
		picture
	);
	const nested = useContext(InItemHover);
	if (nested || !preview) {
		return art;
	}
	return (
		<ItemHover
			item={{
				...preview,
				color: preview.color ?? color ?? null,
				function: preview.function ?? effect?.fn ?? undefined,
				image: preview.image ?? image ?? null,
				quality: preview.quality ?? quality ?? null,
				type: preview.type ?? effect?.type ?? undefined,
			}}
			render={art}
		/>
	);
}

/** The text item behind a preview card, for a picture without `effect`. */
function previewEffect(
	preview: ShownItem | false | null
): EffectItem | undefined {
	return preview && (preview.head || itemEffectOf(preview.type))
		? { fn: preview.function, head: preview.head, type: preview.type }
		: undefined;
}

/**
 * Art drawn from the item's own data: a Paint Can in its paint (#1357), a
 * text item's text, a site look as worn, a bounty head. Null for every other item.
 */
function ownArt({
	alt,
	effect,
	image,
	priority,
	quality,
}: {
	alt: string;
	effect: EffectItem | undefined;
	image: string | null | undefined;
	priority: boolean;
	quality: string | null | undefined;
}): ReactElement | null {
	if (effect?.head) {
		return <HeadArt label={alt} look={effect.head} />;
	}
	const look = siteFlairOfImage(image);
	if (look) {
		return <SiteLookArt id={look} name={alt} priority={priority} />;
	}
	const tf2Look = tf2WardrobeOfImage(image);
	if (tf2Look) {
		return <LookImage id={tf2Look} image={image ?? ""} label={alt} />;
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

/** Drawn art whose colour is the item's function. */
const COLOURED_ART = new Set<string>(["chat-dye", "name-dye", "tag"]);

/** The picture element itself (a hook: it remembers a failed load). */
function useItemArt({
	image,
	alt,
	className,
	size,
	sizes,
	priority,
	quality,
	color,
	drawn: placed,
	effect,
	turning,
}: {
	image: string | null | undefined;
	alt: string;
	className?: string;
	size: number;
	sizes?: string;
	priority: boolean;
	quality?: string | null;
	color?: string | null;
	drawn?: ReactElement | null;
	effect?: EffectItem;
	turning?: boolean;
}): ReactElement {
	const kind = alt ? itemArtKind({ image, type: effect?.type }) : null;
	// A dye's function is its colour.
	const ownColour = kind !== null && COLOURED_ART.has(kind);
	const tagColor = color ?? (ownColour ? effect?.fn : null);
	const brand = brandCardOf(image, alt, effect?.fn);
	const still = cardStill(brand);
	const src = still ?? paintedArt(image, alt) ?? itemImageUrl(image);
	// Legacy art comes as a smaller WebP (lib/art-src.ts); when that fails the
	// original loads, and when that fails too the default picture shows.
	const [failed, setFailed] = useState<{ src: string; times: number } | null>(
		null
	);
	const tries = failed?.src === src ? failed.times : 0;
	const shown = itemPictureSrc(src, tries, size, sizes);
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
	const onError = () => setFailed({ src, times: tries + 1 });
	const photo = { alt, imgRef, onError, priority, size, src, turning };
	if (brand) {
		return brandPicture(brand, still && shown ? { ...photo, shown } : null, {
			alt,
			className,
			priority,
			size,
		});
	}
	const own = placed ?? ownArt({ alt, effect, image, priority, quality });
	if (own) {
		return (
			<span className={cn("block size-full select-none", className)}>
				<Suspense>{own}</Suspense>
			</span>
		);
	}
	if (kind) {
		return (
			<span className={cn("block size-full select-none", className)}>
				{priority ? <EarlyDrawnArt kind={kind} /> : null}
				<GeneratedItemArt
					color={tagColor}
					kind={kind}
					name={alt}
					qualityColor={quality ? qualityColor(quality) : null}
				/>
			</span>
		);
	}
	if (!shown) {
		return noPicture({ alt, className, size });
	}
	return inPaint(effect, className, (ownClass) =>
		itemPhoto({ ...photo, className: ownClass, shown })
	);
}

/**
 * The picture `draw` makes, in the paint of a trail or backbling (#309) or in
 * the tint of a pet (#6996), which drawnSpec hands over. The outer span takes the hover card's handlers then.
 */
function inPaint(
	effect: EffectItem | undefined,
	className: string | undefined,
	draw: (className?: string) => ReactElement
): ReactElement {
	const tinted =
		effect?.type === PET_ITEM_TYPE || isTintedItemType(effect?.type);
	const tint = tinted ? parsePaintSpec(effect?.fn) : null;
	if (!tint) {
		return draw(className);
	}
	return (
		<span className={cn("block size-full select-none", className)}>
			<Suspense fallback={draw()}>
				<PaintTint spec={tint}>{draw()}</PaintTint>
			</Suspense>
		</span>
	);
}

/**
 * The item frame of the old site: no outline, a fade into the quality colour
 * at the bottom and a 2px rule of that colour under it (`.item-frame`,
 * item-frame.css). Spread it on the tile next to the `item-frame` class:
 * `<span className="item-frame …" {...itemFrame(item.quality)} />`.
 * `data-quality` is there for the effects of the higher rarities, and `ref`
 * for the shine of Titanium, which runs only on screen.
 *
 * A copy with an effect (#1449) hands it over too, and the frame gets the
 * purple Unusual border inside its rarity colour (#1724):
 * `{...itemFrame(item.quality, { unusual: item.unusual })}`.
 */
export const itemFrame = (
	quality: string | null | undefined,
	{ unusual }: { unusual?: UnusualEffectView | null } = {}
) => {
	const known = (normalizeQuality(quality) ?? "Common").toLowerCase();
	return {
		"data-quality": known,
		"data-unusual": unusual ? "" : undefined,
		ref: shineRef(known),
		style: { "--q": qualityColor(quality) } as CSSProperties,
	};
};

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
