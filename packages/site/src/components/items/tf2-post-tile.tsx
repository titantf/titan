"use client";

import { type CSSProperties, Suspense } from "react";

import { formatNumber } from "@/lib/format";
import { itemSlots, type Tf2TileProps } from "@/lib/item-slots";
import { platform } from "@/lib/platform";

/** A site path as it is on the site; Titan Desktop is not on its address. */
const addressOf = (image: string): string =>
	image.startsWith("/") && !itemSlots()
		? `${platform().origin()}${image}`
		: image;

interface Tf2PostTileProps extends Tf2TileProps {
	/** Width and height, about, in CSS pixels. */
	size: number;
}

/** The picture in its quality colour, named for a screen reader. */
function PlainTf2Tile({
	count = 1,
	image,
	label,
	size,
	tone,
}: Tf2PostTileProps) {
	return (
		<span
			className="item-frame ann-trade-tf2"
			style={{ "--q": tone } as CSSProperties}
			title={label}
		>
			{/* biome-ignore lint/performance/noImgElement: static item art; the launcher has no image loader */}
			<img
				alt={label}
				decoding="async"
				height={size}
				loading="lazy"
				referrerPolicy="no-referrer"
				src={addressOf(image)}
				width={size}
			/>
			{count > 1 ? (
				<span aria-hidden="true" className="ann-trade-count">
					x{formatNumber(count)}
				</span>
			) : null}
		</span>
	);
}

/**
 * A TF2 item in a feed post (#1369): the site's own tile, which opens the
 * item's card (#5071), or the plain picture in Titan Desktop. Styled in
 * announce-trades.css.
 */
export function Tf2PostTile(props: Tf2PostTileProps) {
	const Tile = itemSlots()?.Tf2Tile;
	const { size, ...item } = props;
	const plain = <PlainTf2Tile {...props} />;
	return Tile ? (
		<Suspense fallback={plain}>
			<Tile {...item} />
		</Suspense>
	) : (
		plain
	);
}
