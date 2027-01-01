"use client";

import { cn } from "@hype/ui/lib/utils";
import { Maximize2Icon } from "lucide-react";

import {
	VIEWER_THUMB,
	ViewerTrigger,
} from "@/components/media-viewer/media-viewer";
import { Settled } from "@/components/site/settled";

import type { GalleryImage, GallerySetId } from "./types";
import { VideoMark } from "./video-mark";
import {
	captionOf,
	describe,
	imageSrc,
	tileShape,
	whenLabel,
} from "./wall-layout";
import "@/gallery.css";

/** Tile widths on screen, for the browser's pick between the 480 and 960 px files. */
const SIZES =
	"(min-width: 1500px) 17vw, (min-width: 1180px) 20vw, (min-width: 860px) 25vw, (min-width: 520px) 33vw, 50vw";
const WIDE_SIZES =
	"(min-width: 1500px) 34vw, (min-width: 1180px) 40vw, (min-width: 860px) 50vw, (min-width: 520px) 66vw, 100vw";

/** The top tiles of a phone: they load ahead of the page's scripts. */
const FIRST_TILES = 4;

function Tile({
	image,
	set,
	base,
	varied,
	eager,
	first,
}: {
	image: GalleryImage;
	set: GallerySetId;
	base: string;
	varied: boolean;
	eager: boolean;
	/** One of the first on the screen: ahead of the scripts. */
	first: boolean;
}) {
	const shape = tileShape(image, varied);
	const title = captionOf(image);
	return (
		<li
			className="p-[3px]"
			style={{
				gridColumn: `span ${shape.cols}`,
				gridRow: `span ${shape.rows}`,
			}}
		>
			<ViewerTrigger
				aria-label={`Open ${image.video ? "video" : "picture"}. ${describe(image)}`}
				className="relative block size-full overflow-hidden rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
				data-photo={image.id}
				itemId={image.id}
				style={{ backgroundColor: image.color }}
			>
				{(imageRef) => (
					<>
						<Settled>
							{/* biome-ignore lint/performance/noImgElement: stored WebP versions from the media host; no next/image loader */}
							<img
								alt=""
								className={cn("size-full object-cover", VIEWER_THUMB)}
								decoding="async"
								fetchPriority={first ? "high" : undefined}
								height={image.height}
								loading={eager ? "eager" : "lazy"}
								ref={imageRef}
								sizes={shape.cols === 2 ? WIDE_SIZES : SIZES}
								src={imageSrc(base, set, image.id, 480)}
								srcSet={`${imageSrc(base, set, image.id, 480)} 480w, ${imageSrc(base, set, image.id, 960)} 960w`}
								width={image.width}
							/>
						</Settled>
						{image.video ? <VideoMark seconds={image.video.seconds} /> : null}
						<span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end gap-2 bg-linear-to-t from-black/75 to-transparent px-2.5 pt-8 pb-2 text-left text-white opacity-0 transition-opacity duration-200 group-hover/viewer:opacity-100 group-focus-visible/viewer:opacity-100">
							<span className="min-w-0 flex-1">
								{title ? (
									<span className="block truncate font-semibold text-sm">
										{title}
									</span>
								) : null}
								<span className="block truncate text-white/80 text-xs">
									{whenLabel(image)}
								</span>
							</span>
							<Maximize2Icon aria-hidden="true" className="size-4 shrink-0" />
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
 * tile opens the gallery's viewer, which wraps the wall (./lightbox). A
 * picture shows as soon as it is in, over its own colour: a fade-in that
 * waits for the script hid it for seconds on a slow phone.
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
						first={index < Math.min(eagerCount, FIRST_TILES)}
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
