"use client";

// The marks on the tile of a present (#1778): the gift in its corner, and for
// one you wrapped yourself the small picture of what is inside. Nobody else is
// ever sent the item, so there is nothing to draw for them.
// Every item tile loads this; the row with the facts is inside-row.tsx.
import { plainText, shownName } from "@hype/contracts/colour-codes";
import { styledName } from "@hype/contracts/item-styles";
import { qualityName } from "@hype/contracts/quality-name";
import { shinyName } from "@hype/contracts/shiny";
import { strangePrefix } from "@hype/contracts/strange";
import { unusualLine, unusualName } from "@hype/contracts/unusual-effects";
import { cn } from "@hype/ui/lib/utils";

import { ShinyMark } from "@/components/items/shiny-mark";
import { GiftGlyph } from "./gift-badge";
import { itemFrame } from "./item-image";
import { ItemPicture } from "./item-picture";
import type { SiteItem } from "./preview/preview-from";

/** The smallest picture the art comes in. */
const PICTURE = 48;

/** "Unusual Rare Party Hat", in plain words. */
export const insideName = (item: SiteItem): string =>
	shinyName(
		item.shiny,
		`${strangePrefix(item.strange, item.customName)}${unusualName(
			item.unusual,
			qualityName(
				item.quality,
				styledName(plainText(shownName(item)), item.styles, item.customName)
			)
		)}`
	);

/** The same with the effect, where no line under it says that. */
export const insideWords = (item: SiteItem): string =>
	[insideName(item), item.unusual ? unusualLine(item.unusual) : null]
		.filter(Boolean)
		.join(", ");

/** Top right of a wrapped item, whoever wrapped it. */
export function PresentMark({ className }: { className?: string }) {
	return (
		<span
			className={cn(
				"absolute top-0.5 right-0.5 flex size-4 items-center justify-center rounded bg-background/90 text-brand-text",
				className
			)}
			data-present=""
			title="Gift wrapped"
		>
			<GiftGlyph />
		</span>
	);
}

/** The item in its own frame, small. What is said for it is next to it. */
export function InsidePicture({
	className,
	item,
}: {
	className?: string;
	item: SiteItem;
}) {
	const frame = itemFrame(item.quality, { unusual: item.unusual });
	return (
		<span
			className={cn(
				"item-frame relative flex items-center justify-center overflow-hidden",
				className
			)}
			{...frame}
			aria-hidden
		>
			<ItemPicture
				className="p-[6%]"
				item={item}
				preview={false}
				size={PICTURE}
			/>
			<ShinyMark shiny={item.shiny} />
		</span>
	);
}

/** Bottom right of your own present: what is inside. */
export function InsideMark({ item }: { item: SiteItem }) {
	return (
		<span
			className="absolute right-0.5 bottom-0.5 size-[42%] rounded-md bg-background/90 shadow-sm"
			data-inside=""
			title={`Inside: ${insideWords(item)}`}
		>
			<InsidePicture className="size-full" item={item} />
			{item.unusual ? (
				<span className="sr-only">{unusualLine(item.unusual)}</span>
			) : null}
		</span>
	);
}
