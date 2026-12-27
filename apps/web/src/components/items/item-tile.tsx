"use client";

import { quoted, realNameLine } from "@hype/contracts/item-tags";
import { strangeLine } from "@hype/contracts/strange";
import { unusualLine } from "@hype/contracts/unusual-effects";
import { isBrokenWear } from "@hype/contracts/weapon-wear";
import { cn } from "@hype/ui/lib/utils";
import { BookCheckIcon, HeartIcon } from "lucide-react";
import type { ReactNode } from "react";

import { headLabel } from "@/components/bounty-heads/head-text";
import { PopIcon } from "@/components/core/micro/pop-icon";
import { PictureLabel } from "@/components/core/picture-label";
import { BrokenMark, brokenArt } from "@/components/items/broken-mark";
import { ShinyMark } from "@/components/items/shiny-mark";
import { UnusualBehind } from "@/components/items/unusual-look";
import { WearMark, wearText } from "@/components/items/weapon-wear";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";
import { formatNumber } from "@/lib/format";

import { GiftBadge } from "./gift-badge";
import { giftLabel } from "./gift-line";
import { InsideMark, insideWords, PresentMark } from "./inside-row";
import { itemFrame } from "./item-image";
import { ItemPicture } from "./item-picture";
import { asPresent, insideOf } from "./present";
import { CARD_ONLY } from "./preview/hover-press";
import type { SiteItem } from "./preview/preview-from";
import { type SaidBeside, tileName } from "./tile-words";

/** An item of any API answer, with what your own backpack says about it. */
export interface TileItem extends SiteItem {
	/** The item is in your collection book (#1619): draws the book mark. */
	inBook?: boolean;
	/** Arrived since you last looked (#226): draws the "New" mark. */
	unseen?: boolean;
}

/** A named size, the side in CSS pixels, or as wide as the place it is in. */
type TileSize = "sm" | "md" | "lg" | "fill" | number;

const SIDE = { fill: 128, lg: 112, md: 80, sm: 56 } as const;
const SIZE_CLASS = {
	fill: "aspect-square w-full",
	lg: "size-28",
	md: "size-20",
	sm: "size-14",
} as const;
/** Below this side only the present and the count fit on the picture. */
const SMALL = 48;

/** A deleted item: the empty box, without a card. */
const GONE: TileItem = { itemId: null, name: "Item" };

/** What a screen reader says for a tile after the item's name. */
const tileDetails = (
	item: TileItem,
	inside: TileItem | null,
	note?: string,
	count?: number
): string =>
	[
		item.customName ? realNameLine(item.name) : null,
		item.customText ? quoted(item.customText) : null,
		inside ? `inside: ${insideWords(inside)}` : null,
		count ? `${formatNumber(count)} copies` : null,
		item.head ? headLabel(item.head) : null,
		item.strange ? strangeLine(item.strange) : null,
		item.unusual ? unusualLine(item.unusual) : null,
		item.wear ? wearText(item.wear) : null,
		item.gift ? giftLabel(item.gift) : null,
		item.inBook && !item.wrap ? "in your book" : null,
		item.unseen ? "new" : null,
		note,
	]
		.filter(Boolean)
		.join(", ");

/** Top left corner: "New" until it was opened, "Ltd". */
function CornerWords({
	limited,
	unseen,
}: {
	limited: boolean;
	unseen: boolean;
}) {
	if (!(limited || unseen)) {
		return null;
	}
	return (
		<span className="absolute top-0.5 left-0.5 flex items-center gap-0.5">
			{unseen ? (
				<span className="inline-flex h-4 items-center rounded-full bg-brand px-1.5 font-bold text-[10px] text-brand-foreground leading-none">
					New
				</span>
			) : null}
			{limited ? (
				<span className="rounded bg-foreground px-1 font-mono text-[9px] text-background uppercase">
					Ltd
				</span>
			) : null}
		</span>
	);
}

/** Never had: dashed and grey. Had before (#1666): dimmed in its own frame. */
const unownedLook = (missing = false, past = false): string => {
	if (missing) {
		return "border-dashed opacity-40 grayscale";
	}
	return past ? "opacity-60" : "";
};

/** Top right: the item is in your collection book. */
function InBookMark() {
	return (
		<span
			className="absolute top-0.5 right-0.5 rounded bg-background/90 p-0.5 text-success"
			title="In your book"
		>
			<BookCheckIcon aria-hidden className="size-3" />
		</span>
	);
}

/** The marks of a tile with room for them, over its picture. */
function TileMarks({
	copy,
	favourite,
	inside,
	item,
	many,
}: {
	/** The copy as sent; `item` is what is shown of it. */
	copy: TileItem;
	favourite: boolean;
	/** What is in a present you wrapped: it has the bottom right corner. */
	inside: TileItem | null;
	item: TileItem;
	/** The count, when it is above 1. */
	many?: number;
}) {
	const limited = Boolean(item.limited);
	const unseen = Boolean(copy.unseen);
	return (
		<>
			{/* First: a broken weapon's veil goes under the other marks. */}
			{item.wear && !copy.wrap ? <WearMark wear={item.wear} /> : null}
			<ShinyMark
				shiny={item.shiny}
				// "New" and "Ltd" have the corner: the star goes under them.
				starClassName={limited || unseen ? "top-5" : undefined}
			/>
			<CornerWords limited={limited} unseen={unseen} />
			{/* Pops in when favourited from the grid (quick favourite). */}
			<PopIcon
				className={cn(
					"absolute size-3.5 text-[rgb(235_75_75)]",
					// The count has the corner; a counted tile has no gift badge.
					many || inside ? "left-1" : "right-1",
					// With an item inside, the count is on the left as well.
					many && inside ? "bottom-5" : "bottom-1"
				)}
				on={favourite}
			>
				{favourite ? <HeartIcon className="size-full fill-current" /> : null}
			</PopIcon>
			{item.gift ? <GiftBadge gift={item.gift} /> : null}
			{many ? (
				<span
					className={cn(
						"absolute bottom-0.5 rounded bg-background/90 px-1 font-semibold text-[11px] text-foreground tabular-nums leading-4",
						inside ? "left-0.5" : "right-0.5"
					)}
				>
					x{formatNumber(many)}
				</span>
			) : null}
			{item.inBook && !copy.wrap ? <InBookMark /> : null}
			{copy.wrap ? <PresentMark /> : null}
			{inside ? <InsideMark item={inside} /> : null}
		</>
	);
}

/** The marks of a tile in a line of text or a row: present, count. */
function SmallMarks({
	inside,
	item,
	many,
}: {
	inside: TileItem | null;
	item: TileItem;
	many?: number;
}) {
	return (
		<>
			{isBrokenWear(item.wear) ? <BrokenMark label={false} /> : null}
			<ShinyMark shiny={item.shiny} />
			{many ? (
				<span
					className={cn(
						"absolute rounded bg-background/90 px-0.5 font-mono text-[9px] text-foreground tabular-nums leading-tight",
						item.wrap ? "bottom-0 left-0" : "top-0 right-0"
					)}
				>
					x{formatNumber(many)}
				</span>
			) : null}
			{item.wrap ? (
				<PresentMark className="top-0 right-0 size-3 [&>svg]:size-2" />
			) : null}
			{inside ? <InsideMark item={inside} /> : null}
		</>
	);
}

/** The side of a tile in CSS pixels, and how it is set. */
function tileBox(size: TileSize) {
	if (typeof size !== "number") {
		return { className: SIZE_CLASS[size], side: SIDE[size], style: {} };
	}
	return {
		className: "shrink-0",
		side: size,
		style: { height: size, width: size },
	};
}

/** A tile with an action or a card is a button, any other a picture. */
function tileRole(
	interactive: boolean,
	onClick: (() => void) | undefined,
	disabled: boolean | undefined
) {
	if (!interactive) {
		return { role: "img" };
	}
	return {
		[CARD_ONLY]: onClick ? undefined : "",
		disabled,
		onClick,
		type: "button" as const,
	};
}

/** A button is named through its picture; a plain tile carries the name itself. */
const nameArt = (interactive: boolean, name: string, picture: ReactNode) =>
	interactive ? <PictureLabel label={name}>{picture}</PictureLabel> : picture;

/** A plain tile with no words of its own is skipped: those beside it say it all. */
const tileWords = (interactive: boolean, name: string) =>
	name || interactive
		? { "aria-label": interactive ? undefined : name }
		: { "aria-hidden": true };

/** An item you do not have is shown without the light and star of a Shiny one. */
const shineOf = (copy: TileItem, missing: boolean | undefined): TileItem =>
	missing ? { ...copy, shiny: undefined } : copy;

/**
 * The one item tile of the site (#1621): the picture in the item frame, with
 * the purple border of an Unusual copy, the light and star of a Shiny one
 * (#313) and the marks of the copy it shows
 * (gift, wear, count, heart, collection book; on a present the gift mark and,
 * for the player who wrapped it, the item inside). Its picture opens the one preview card with the
 * same copy's details. Pass the item as the API sent it.
 *
 * Alone it is a button, so the card opens on focus. Inside a link or a button
 * pass `tooltip={false}`: it is a picture there, and the card opens on the
 * focus of what it sits in. Say with `beside` what the words next to it already
 * tell, or a screen reader reads the item's name twice.
 */
export function ItemTile({
	badge,
	beside,
	className,
	copyId,
	count,
	disabled,
	effect = false,
	extra,
	favourite,
	item: given,
	label,
	missing,
	note,
	onClick,
	past,
	preview = true,
	priority,
	selected,
	size = "md",
	sizes,
	tooltip = true,
	turning,
}: {
	/** What the place adds on the tile itself (a price, a tick). */
	badge?: ReactNode;
	/** What the words next to the tile say, so it does not say it again. */
	beside?: SaidBeside;
	className?: string;
	/** Inventory id of your own copy: its card can add it to your book. */
	copyId?: string;
	count?: number;
	disabled?: boolean;
	/** Plays the Unusual effect behind the picture: one large tile only. */
	effect?: boolean;
	/** What the place adds under the item in the preview card (a price). */
	extra?: ReactNode;
	favourite?: boolean;
	/** Null: the item was deleted. */
	item: TileItem | null;
	/** Said instead of the item's own words. */
	label?: string;
	missing?: boolean;
	/** A line for the screen reader and the preview card. */
	note?: string;
	onClick?: () => void;
	/** Had before, not now (#1666): dimmed in its own frame, unlike `missing`. */
	past?: boolean;
	/** Off where the item is already shown in full next to the tile. */
	preview?: boolean;
	/** First-row tile: eager, high-priority image. */
	priority?: boolean;
	selected?: boolean;
	size?: TileSize;
	/** With `fill`: how wide the tile is drawn, as an <img> `sizes` value. */
	sizes?: string;
	tooltip?: boolean;
	/** The one large tile of an item's window or page: a coin turns. */
	turning?: boolean;
}) {
	const copy = given ?? GONE;
	const item = asPresent(shineOf(copy, missing));
	const inside = insideOf(copy);
	// A present someone else wrapped hides what is inside, its card too.
	const hidden = item !== copy && !inside;
	// A tile without an action and without a tooltip (e.g. inside a link, or a
	// missing card) is a picture, not a button: no no-op Tab stop, no
	// interactive content nested in an <a>.
	const interactive = Boolean(onClick) || (tooltip && given !== null);
	const Tag = interactive ? "button" : "span";
	const many = count !== undefined && count > 1 ? count : undefined;
	const box = tileBox(size);
	const small = box.side < SMALL;
	const frame = itemFrame(missing ? null : item.quality, {
		unusual: missing ? null : item.unusual,
	});
	const name =
		label ??
		[
			tileName(item, interactive ? undefined : beside),
			tileDetails(item, inside, note, many),
		]
			.filter(Boolean)
			.join(", ");
	const picture: ReactNode = (
		<>
			{effect ? <UnusualBehind unusual={item.unusual} /> : null}
			<ItemPicture
				className={brokenArt(item.wear)}
				copyId={copy.wrap ? undefined : copyId}
				count={many}
				extra={extra ?? note}
				item={copy}
				preview={preview && given !== null && !hidden}
				priority={priority}
				size={Math.max(box.side, SMALL)}
				sizes={sizes}
				turning={turning}
			/>
			{small ? (
				<SmallMarks inside={inside} item={item} many={many} />
			) : (
				<TileMarks
					copy={copy}
					favourite={Boolean(favourite)}
					inside={inside}
					item={item}
					many={many}
				/>
			)}
			{badge}
		</>
	);
	return (
		<Tag
			className={cn(
				"item-frame group relative flex items-center justify-center overflow-hidden disabled:cursor-not-allowed disabled:opacity-50",
				box.className,
				unownedLook(missing, past),
				selected &&
					"ring-2 ring-foreground ring-offset-2 ring-offset-background",
				// In a link or a button the tile keeps the hand of what it is in.
				!onClick && tooltip && "cursor-default",
				className
			)}
			{...tileRole(interactive, onClick, disabled)}
			{...tileWords(interactive, name)}
			data-selected={selected ? "" : undefined}
			{...frame}
			style={{
				...frame.style,
				...box.style,
				// A percentage would be taken from the row's width, not the tile's.
				padding: size === "fill" ? "7%" : Math.round(box.side * 0.075),
			}}
		>
			{nameArt(interactive, name, picture)}
		</Tag>
	);
}

/** A row of tiles with "+3" for the ones that are not drawn. */
export function ItemStrip<T extends TileItem>({
	extraOf,
	items,
	max = 8,
	size = 32,
	tooltip,
}: {
	/** What the place adds to an item's preview card (its price). */
	extraOf?: (item: T) => ReactNode;
	items: readonly T[];
	max?: number;
	size?: TileSize;
	/** False inside a link or a button (see ItemTile). */
	tooltip?: boolean;
}) {
	const rest = items.length - max;
	return (
		<div className="flex flex-wrap items-center gap-1">
			{items.slice(0, max).map((item) => (
				<ItemTile
					extra={extraOf?.(item)}
					item={item}
					key={item.id ?? item.itemId ?? item.name}
					size={size}
					tooltip={tooltip}
				/>
			))}
			{rest > 0 ? (
				<span className="px-1 text-muted-foreground text-xs tabular-nums">
					+{formatNumber(rest)}
				</span>
			) : null}
		</div>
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
		// The tighter gap on a phone fits a fourth tile in a 390 px wide row.
		<div
			className={cn("flex flex-wrap gap-1.5 sm:gap-2", className)}
			data-long-list="tiles"
		>
			{children}
		</div>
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
