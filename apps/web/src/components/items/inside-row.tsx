"use client";

// What is inside a present you wrapped yourself (#1778): the small picture in
// the corner of its tile, and the row in its window and its preview card.
// Nobody else is ever sent the item, so there is nothing to draw for them.
import { plainText, shownName } from "@hype/contracts/colour-codes";
import { styledName } from "@hype/contracts/item-styles";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { qualityName } from "@hype/contracts/quality-name";
import { shinyName } from "@hype/contracts/shiny";
import { strangePrefix } from "@hype/contracts/strange";
import { unusualLine, unusualName } from "@hype/contracts/unusual-effects";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";

import { copyFacts } from "@/components/inventory/copy-facts";
import { ItemFullName } from "@/components/inventory/item-full-name";
import { ShinyMark } from "@/components/items/shiny-mark";
import { qualityTextColor } from "@/lib/name-color";
import { GiftGlyph } from "./gift-badge";
import { itemHref } from "./history/item-href";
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
function InsidePicture({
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

/** The full name, with its level, serial, effect, paint and wear under it. */
export function InsideRow({
	item,
	inCard = false,
}: {
	/** In the preview card, which is dark in both themes. */
	inCard?: boolean;
	item: SiteItem;
}) {
	const name = plainText(item.name);
	const facts = copyFacts(item).filter((fact) => fact !== name);
	const muted = cn("text-xs", inCard ? "opacity-75" : "text-muted-foreground");
	const type = item.type ? itemTypeName(item.type) : null;
	return (
		<div
			className={cn(
				"flex items-center gap-3 rounded-md p-3 text-left",
				inCard ? "item-tip-extra bg-white/10" : "bg-tint"
			)}
		>
			<InsidePicture className="size-14 shrink-0" item={item} />
			<div className="min-w-0 text-sm">
				<p className={muted}>Inside, only you can see this</p>
				<p
					className="break-words font-semibold"
					style={{ color: qualityTextColor(item.quality) }}
				>
					{item.serial ? (
						<Link
							className="hover:underline focus-visible:underline"
							href={itemHref(item.serial)}
						>
							<ItemFullName item={item} />
						</Link>
					) : (
						<ItemFullName item={item} />
					)}
				</p>
				<p className={muted}>{[type, ...facts].filter(Boolean).join(" · ")}</p>
			</div>
		</div>
	);
}
