"use client";

import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";

import {
	MediaViewer,
	VIEWER_THUMB,
	type ViewerItem,
	ViewerTrigger,
} from "@/components/media-viewer/media-viewer";
import { Settled } from "@/components/site/settled";
import { TAP_LINE } from "@/lib/tap-area";

/**
 * Real in-game screenshots from the We Are Titan pool, cropped so no player
 * names or chat show. Files live in public/landing/photos as
 * `<file>-<width>.webp` plus `<file>-full.webp` at the crop's own size.
 */
const PHOTOS = {
	servers: {
		file: "play-full-server",
		widths: [800, 1200],
		width: 1440,
		height: 1080,
		alt: "A server packed with BLU Heavies eating lunch together at long tables.",
		caption: "Lunch on a full server.",
	},
	economy: {
		file: "earn-candy-drop",
		widths: [800, 1200, 1600],
		width: 1728,
		height: 1080,
		alt: "The floor of a server flooded with candy pumpkin drops, with the Titan Level XP bar in the corner.",
		caption: "A candy drop flood, Titan Level bar up top.",
	},
	casino: {
		file: "risk-supply-chest",
		widths: [800, 1200],
		width: 1395,
		height: 1046,
		alt: "A Mann vs. Machine supply chest wrapped in a red ribbon, with the prompt to hold reload to loot it.",
		caption: "Supply chests have arrived.",
	},
} as const;

export type LandingPhotoName = keyof typeof PHOTOS;

const path = (file: string, size: number | "full") =>
	`/landing/photos/${file}-${size}.webp`;

/**
 * A chapter's screenshot: fills its rounded frame edge to edge, loads lazily
 * at the size the column needs, and opens full size in the site's viewer.
 * Photos look the same in both themes, so there is one file per size.
 */
export function LandingPhoto({
	name,
	sizes,
	className,
}: {
	name: LandingPhotoName;
	/** How wide the frame is drawn, for the browser's pick from `srcSet`. */
	sizes: string;
	className?: string;
}) {
	const photo = PHOTOS[name];
	const id = `landing-${name}`;
	const item: ViewerItem = {
		alt: photo.alt,
		caption: photo.caption,
		height: photo.height,
		id,
		meta: "From We Are Titan",
		src: path(photo.file, "full"),
		thumb: path(photo.file, 800),
		width: photo.width,
	};
	const srcSet = [
		...photo.widths.map((w) => `${path(photo.file, w)} ${w}w`),
		`${path(photo.file, "full")} ${photo.width}w`,
	].join(", ");
	return (
		<figure className={cn("min-w-0", className)}>
			<MediaViewer items={[item]} label={photo.caption}>
				<ViewerTrigger
					aria-label={`Open the picture: ${photo.alt}`}
					className="block w-full overflow-hidden rounded-[22px] bg-tint outline-none focus-visible:ring-2 focus-visible:ring-ring"
					itemId={id}
				>
					{(imageRef) => (
						<Settled>
							{/* biome-ignore lint/performance/noImgElement: static files in public/ with their own srcSet; the viewer needs the <img> ref */}
							<img
								alt={photo.alt}
								className={cn("block h-auto w-full object-cover", VIEWER_THUMB)}
								decoding="async"
								draggable={false}
								height={photo.height}
								loading="lazy"
								ref={imageRef}
								sizes={sizes}
								src={path(photo.file, 1200)}
								srcSet={srcSet}
								width={photo.width}
							/>
						</Settled>
					)}
				</ViewerTrigger>
			</MediaViewer>
			<figcaption className="mt-2 px-1 font-semibold text-xs">
				{photo.caption}{" "}
				<Link
					className={cn(
						"inline-block underline decoration-current/40 underline-offset-2 hover:decoration-current",
						TAP_LINE
					)}
					href="/weare"
				>
					From We Are Titan
				</Link>
			</figcaption>
		</figure>
	);
}
