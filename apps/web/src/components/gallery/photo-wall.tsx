"use client";

import { cn } from "@hype/ui/lib/utils";
import { useState } from "react";

import {
	VIEWER_THUMB,
	ViewerTrigger,
} from "@/components/media-viewer/media-viewer";

import type { GalleryImage, GallerySetId } from "./types";
import {
	describe as describeImage,
	imageSrc,
	tileShape,
	titleOf,
	whenLabel,
} from "./wall-layout";

/** Tile widths on screen, for the browser's pick between the 480 and 960 px files. */
const SIZES =
	"(min-width: 1500px) 17vw, (min-width: 1180px) 20vw, (min-width: 860px) 25vw, (min-width: 520px) 33vw, 50vw";
const WIDE_SIZES =
	"(min-width: 1500px) 34vw, (min-width: 1180px) 40vw, (min-width: 860px) 50vw, (min-width: 520px) 66vw, 100vw";

function Tile({
	image,
	set,
	base,
	varied,
	eager,
}: {
	image: GalleryImage;
	set: GallerySetId;
	base: string;
	varied: boolean;
	eager: boolean;
}) {
	const [loaded, setLoaded] = useState(false);
	const shape = tileShape(image, varied);
	const title = titleOf(image.name);
	return (
		<li
			className="p-[3px]"
			style={{
				gridColumn: `span ${shape.cols}`,
				gridRow: `span ${shape.rows}`,
			}}
		>
			<ViewerTrigger
				aria-label={`Open picture. ${describeImage(image)}`}
				className="focus-visible:ring-ring focus-visible:ring-offset-background relative block size-full overflow-hidden rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
				data-photo={image.id}
				itemId={image.id}
				style={{ backgroundColor: image.color }}
			>
				{(imageRef) => (
					<>
						{/* biome-ignore lint/performance/noImgElement: stored WebP versions from the media host; no next/image loader */}
						{/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: onLoad is a load event (fade-in), not a user interaction */}
						<img
							alt=""
							className={cn(
								"size-full object-cover",
								VIEWER_THUMB,
								"transition-[opacity,transform] duration-500",
								loaded ? "opacity-100" : "opacity-0"
							)}
							decoding="async"
							height={image.height}
							loading={eager ? "eager" : "lazy"}
							onLoad={() => setLoaded(true)}
							ref={(node) => {
								imageRef(node);
								// Already in the cache: the load event fired before hydration.
								if (node?.complete) {
									setLoaded(true);
								}
							}}
							sizes={shape.cols === 2 ? WIDE_SIZES : SIZES}
							src={imageSrc(base, set, image.id, 480)}
							srcSet={`${imageSrc(base, set, image.id, 480)} 480w, ${imageSrc(base, set, image.id, 960)} 960w`}
							width={image.width}
						/>
						<span className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/75 to-transparent px-2.5 pt-8 pb-2 text-left text-white opacity-0 transition-opacity duration-200 group-hover/viewer:opacity-100 group-focus-visible/viewer:opacity-100">
							{title ? (
								<span className="block truncate text-sm font-semibold">
									{title}
								</span>
							) : null}
							<span className="block truncate text-xs text-white/80">
								{whenLabel(image)}
							</span>
						</span>
					</>
				)}
			</ViewerTrigger>
		</li>
	);
}

/**
 * A masonry wall of pictures. It is a CSS grid whose row height is a sixth of
 * a column (`.gallery-wall`, gallery.css): each tile spans the rows of its
 * shape, so the layout is known before any picture loads and nothing jumps.
 * `varied` gives 16:9 screenshots different crops (see `tileShape`). Each
 * tile opens the gallery's viewer, which wraps the wall (./lightbox).
 */
export function PhotoWall({
	images,
	set,
	base,
	varied,
	eagerCount = 0,
	label,
}: {
	images: GalleryImage[];
	set: GallerySetId;
	/** Where the stored versions live, e.g. "https://media.titan.tf/gallery". */
	base: string;
	varied: boolean;
	/** The first tiles load at once (the top of the page). */
	eagerCount?: number;
	label: string;
}) {
	return (
		<div className="gallery-wall-box">
			<ul aria-label={label} className="gallery-wall">
				{images.map((image, index) => (
					<Tile
						base={base}
						eager={index < eagerCount}
						image={image}
						key={image.id}
						set={set}
						varied={varied}
					/>
				))}
			</ul>
		</div>
	);
}
