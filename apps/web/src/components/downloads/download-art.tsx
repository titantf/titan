"use client";

import { cn } from "@hype/ui/lib/utils";

import {
	MediaViewer,
	VIEWER_THUMB,
	type ViewerItem,
	ViewerTrigger,
} from "@/components/media-viewer/media-viewer";

import type { Download, DownloadPicture } from "./types";

/** The collage never shows more tiles than this; the rest open in the viewer. */
export const MOST_TILES = 5;

/**
 * Grid per tile count: one picture fills it, three and five put the first
 * one large on the left, two and four sit side by side or two by two.
 */
const GRID: Record<number, string> = {
	1: "grid-cols-1",
	2: "grid-cols-2",
	3: "grid-cols-[2fr_1fr] grid-rows-2",
	4: "grid-cols-2 grid-rows-2",
	5: "grid-cols-[2fr_1fr_1fr] grid-rows-2",
};

/** The frame per layout: a banner across the card, or a square beside the steps. */
const FRAME: Record<NonNullable<Download["artLayout"]>, string> = {
	banner: "h-44 sm:h-56",
	side: "aspect-square w-40 sm:w-44",
	stack: "h-44 grid-cols-1 grid-rows-[5fr_3fr] sm:h-56",
};

/** How a tile shows its picture: cut to fill it, or whole. */
function fitOf({ contain, ground }: DownloadPicture): string {
	if (contain) {
		return "size-full object-contain p-2";
	}
	if (ground?.middle) {
		/* The middle 5/8 of the picture is as wide as the tile. */
		return "-ml-[30%] h-full w-[160%] max-w-none object-contain";
	}
	return ground ? "size-full object-contain" : "size-full object-cover";
}

/**
 * A download's real pictures as a collage (like the We Are Titan photo
 * walls). Each tile opens the site's image viewer, which also holds the
 * pictures the collage leaves out, counted on the last tile.
 */
export function DownloadArt({
	art,
	className,
	layout = "banner",
	name,
}: {
	art: DownloadPicture[];
	className?: string;
	layout?: Download["artLayout"];
	name: string;
}) {
	const count = Math.min(art.length, MOST_TILES);
	if (count === 0) {
		return null;
	}
	const items = art.map(
		(picture): ViewerItem => ({
			alt: picture.alt,
			caption: picture.caption ? `${name}: ${picture.caption}` : name,
			height: picture.height,
			id: `art-${picture.src}`,
			src: picture.src,
			thumb: picture.thumb,
			width: picture.width,
		})
	);
	const more = art.length - count;
	const big = count === 3 || count === 5;
	return (
		<MediaViewer items={items} label={`${name} pictures`}>
			<div
				className={cn(
					"grid shrink-0 gap-1 overflow-hidden rounded-lg",
					layout === "stack" ? null : GRID[count],
					FRAME[layout],
					className
				)}
			>
				{art.slice(0, count).map((picture, i) => (
					<ViewerTrigger
						aria-label={[
							`Open ${picture.alt}`,
							picture.caption,
							more > 0 && i === count - 1 ? `+${more}` : null,
						]
							.filter(Boolean)
							.join(", ")}
						className={cn(
							"relative min-h-0 overflow-hidden rounded-md bg-tint outline-none focus-visible:ring-2 focus-visible:ring-ring",
							i === 0 && big && layout !== "stack" && "row-span-2"
						)}
						itemId={`art-${picture.src}`}
						key={picture.src}
						style={{ backgroundColor: picture.ground?.color }}
					>
						{(imageRef) => (
							<>
								{/* biome-ignore lint/performance/noImgElement: a static file in public/, shown as it downloads */}
								<img
									alt={picture.alt}
									className={cn(fitOf(picture), VIEWER_THUMB)}
									decoding="async"
									draggable={false}
									height={picture.height}
									loading="lazy"
									ref={imageRef}
									src={picture.thumb ?? picture.src}
									width={picture.width}
								/>
								{picture.caption ? (
									<span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-md bg-black/65 px-1.5 py-0.5 font-medium text-white text-xs">
										{picture.caption}
									</span>
								) : null}{" "}
								{more > 0 && i === count - 1 ? (
									<span className="pointer-events-none absolute right-1.5 bottom-1.5 rounded-md bg-black/65 px-1.5 py-0.5 font-semibold text-white text-xs tabular-nums">
										{`+${more}`}
									</span>
								) : null}
							</>
						)}
					</ViewerTrigger>
				))}
			</div>
		</MediaViewer>
	);
}
