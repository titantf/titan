"use client";

import { GALLERY_MAP_SET } from "@hype/contracts/gallery-submissions";
import type { GallerySubmission } from "@hype/contracts/gallery-submissions-schemas";
import { Button } from "@hype/ui/components/button";
import { goToNew } from "@hype/ui/lib/focus-near";
import { cn } from "@hype/ui/lib/utils";
import { useState } from "react";

import { Lightbox } from "@/components/gallery/lightbox";
import { SubmissionThumb } from "@/components/gallery/submit/submission-thumb";
import type { GalleryImage } from "@/components/gallery/types";
import { useOpenPhoto } from "@/components/gallery/use-open-photo";
import {
	captionOf,
	describe,
	imageSrc,
	whenLabel,
} from "@/components/gallery/wall-layout";
import {
	VIEWER_THUMB,
	ViewerTrigger,
} from "@/components/media-viewer/media-viewer";
import { MEDIA_ORIGIN } from "@/lib/art-src";

import { useMapThumbnail } from "./use-map-thumbnail";

const BASE = `${MEDIA_ORIGIN}/gallery`;
/** Tiles before "Show all": two rows on a wide screen. */
const FIRST = 8;
const FOCUS =
	"outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";

function Picture({ image }: { image: GalleryImage }) {
	const title = captionOf(image);
	return (
		<>
			<ViewerTrigger
				aria-label={`Open picture. ${describe(image)}`}
				className={cn(
					"relative block aspect-video w-full overflow-hidden rounded-lg",
					FOCUS
				)}
				itemId={image.id}
				style={{ backgroundColor: image.color }}
			>
				{(imageRef) => (
					// biome-ignore lint/performance/noImgElement: a stored WebP version from the media host; no next/image loader
					<img
						alt=""
						className={cn("size-full object-cover", VIEWER_THUMB)}
						decoding="async"
						height={image.height}
						loading="lazy"
						ref={imageRef}
						src={imageSrc(BASE, GALLERY_MAP_SET, image.id, 480)}
						width={image.width}
					/>
				)}
			</ViewerTrigger>
			<div className="min-w-0 pt-1.5">
				{title ? <p className="truncate font-medium text-sm">{title}</p> : null}
				<p className="truncate text-muted-foreground text-xs">
					{image.credit ? `By ${image.credit.name}` : whenLabel(image)}
				</p>
			</div>
		</>
	);
}

/** Under a picture, for staff: make it the map's thumbnail, or undo that. */
function ThumbnailButton({
	image,
	thumbnail,
}: {
	image: GalleryImage;
	thumbnail: ReturnType<typeof useMapThumbnail>;
}) {
	const on = image.thumbnail === true;
	return (
		<div className="pt-1.5">
			{on ? (
				<p className="pb-1 font-medium text-xs">The map's thumbnail</p>
			) : null}
			<Button
				busy={thumbnail.isPending}
				onClick={() => thumbnail.mutate({ key: image.id, on: !on })}
				size="xs"
				type="button"
				variant="secondary"
			>
				{on ? "Use the usual one" : "Set as thumbnail"}
			</Button>
		</div>
	);
}

/**
 * The pictures of a map's gallery, after the player's own ones staff have
 * yet to see (`waiting`; nobody else gets those). `total` counts the
 * accepted ones.
 */
export function MapScreenshotGrid({
	images,
	map,
	onWaiting,
	staff,
	total,
	waiting,
}: {
	images: GalleryImage[];
	/** BSP name. */
	map: string;
	/** A waiting one was pressed: the player's list, where it can be deleted. */
	onWaiting: () => void;
	/** Shows the thumbnail buttons; the server checks the role itself. */
	staff: boolean;
	total: number;
	waiting: GallerySubmission[];
}) {
	const [all, setAll] = useState(false);
	const viewer = useOpenPhoto(images);
	const thumbnail = useMapThumbnail(map);
	const shown = all
		? images
		: images.slice(0, Math.max(1, FIRST - waiting.length));
	return (
		<Lightbox
			{...viewer}
			base={BASE}
			images={images}
			set={GALLERY_MAP_SET}
			total={total}
		>
			{/* Columns by the room beside the sidebar, not by the screen. */}
			<div className="@container">
				<ul className="grid @3xl:grid-cols-4 @lg:grid-cols-3 grid-cols-2 gap-x-3 gap-y-4">
					{waiting.map((shot) => (
						<li className="min-w-0" key={shot.id}>
							<button
								aria-label="Waiting for staff: your screenshot. Open your submissions."
								className={cn("block w-full rounded-lg text-left", FOCUS)}
								onClick={onWaiting}
								type="button"
							>
								<SubmissionThumb className="w-full" submission={shot} />
								<span className="block truncate pt-1.5 font-medium text-sm">
									{shot.caption ?? "Your screenshot"}
								</span>
								<span className="block text-muted-foreground text-xs">
									Waiting for staff
								</span>
							</button>
						</li>
					))}
					{shown.map((image) => (
						<li className="min-w-0" key={image.id}>
							<Picture image={image} />
							{staff ? (
								<ThumbnailButton image={image} thumbnail={thumbnail} />
							) : null}
						</li>
					))}
				</ul>
			</div>
			{shown.length < images.length ? (
				<div className="pt-4 text-center">
					<Button
						onClick={() => setAll(true)}
						onFocus={goToNew}
						size="sm"
						type="button"
						variant="secondary"
					>
						Show all {images.length}
					</Button>
				</div>
			) : null}
		</Lightbox>
	);
}
