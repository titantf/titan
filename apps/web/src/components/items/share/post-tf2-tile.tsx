"use client";

import type { Tf2TileProps } from "@/lib/item-slots";

import { CARD_ONLY } from "../preview/hover-press";
import { Tf2ItemTile } from "../tf2-item-tile";

/**
 * A TF2 item of a feed post (#5071): the site's TF2 tile with its card, on
 * hover, on focus and by a tap. It has no page of its own, so the button does
 * nothing else; the rest of the post's card opens the trade.
 */
export function PostTf2Tile({ count, image, label, look, tone }: Tf2TileProps) {
	return (
		<span className="ann-trade-tile">
			<button aria-label={label} type="button" {...{ [CARD_ONLY]: "" }}>
				<Tf2ItemTile
					className="p-0.5"
					icon={image}
					look={look}
					name={label}
					paint={look?.paint}
					quantity={count}
					slot={null}
					small
					tone={tone ?? undefined}
				/>
			</button>
		</span>
	);
}
