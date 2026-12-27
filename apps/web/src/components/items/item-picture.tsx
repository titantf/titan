"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { styledName } from "@hype/contracts/item-styles";
import type { ReactElement, ReactNode } from "react";

import { drawnSpec } from "@/components/styles/drawn-spec";

import { ItemImg } from "./item-image";
import { type SiteItem, shownItem } from "./preview/preview-from";
import { tagColours } from "./preview/tag-colours";

/**
 * The picture of an item without a tile around it: a place that frames it
 * itself (a big stage, a card that is the frame). It draws the copy as it is,
 * its paint, styles, head and words, and opens the one preview card with all
 * of the copy's details. Every other place shows an ItemTile (item-tile.tsx).
 */
export function ItemPicture({
	alt,
	className,
	copyId,
	count,
	drawn,
	extra,
	item,
	nameBeside = false,
	preview = true,
	priority,
	size,
	sizes,
	turning,
}: {
	/** The item's name when left out. */
	alt?: string;
	className?: string;
	/** Inventory id of your own copy: its card can add it to your book. */
	copyId?: string;
	/** Copies held: a line in the card. */
	count?: number;
	/** What the place draws in place of the picture (see ItemImg). */
	drawn?: ReactElement | null;
	/** Something the place adds under the item in the card (a price). */
	extra?: ReactNode;
	item: SiteItem;
	/**
	 * The words next to the picture say the item's name: a screen reader skips
	 * the picture, so a card or a row is not read twice.
	 */
	nameBeside?: boolean;
	/** Off where the item is already shown in full next to the picture. */
	preview?: boolean;
	/** Above the fold: eager, high-priority image (see ItemImg). */
	priority?: boolean;
	size?: number;
	sizes?: string;
	/** The one large picture of an item's window: a coin turns (see ItemImg). */
	turning?: boolean;
}) {
	const shown = shownItem(item);
	const picture = (
		<ItemImg
			alt={
				alt ?? styledName(plainText(shown.name), shown.styles, shown.customName)
			}
			className={className}
			color={
				shown.paint
					? undefined
					: (tagColours(shown) ?? shown.color ?? undefined)
			}
			drawn={drawn}
			effect={{ fn: drawnSpec(shown), head: shown.head, type: shown.type }}
			image={shown.image}
			preview={
				preview
					? { ...shown, copyId, count: count ?? shown.count, extra }
					: false
			}
			priority={priority}
			quality={shown.quality}
			size={size}
			sizes={sizes}
			turning={turning}
		/>
	);
	// `alt` also picks which art is drawn, so it is never emptied here.
	return nameBeside ? (
		<span aria-hidden="true" className="contents">
			{picture}
		</span>
	) : (
		picture
	);
}
