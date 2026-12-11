"use client";

// Photos on a feed post, shown above its text. One photo is one card; two or
// more sit on a turning ring that drifts at rest, gives under the pointer and
// swipes round. Tapping the front card opens the viewer; tapping a card at
// the side brings it to the front.
//
// The ring is adapted from Bencho's Carousel block (bencho.dev/blocks/
// carousel, by Lorenzo Cabra, MIT): its geometry, spring and throw. Changed
// for the feed: sized to the column, landscape cards, real <img> with alt
// text, two-card fan, dots and side buttons, tap to open. The viewer
// (media-viewer.tsx) swipes, pinches and double-taps to zoom; closed on
// another photo, the ring turns to it.
import { useMemo, useState } from "react";
import type { ViewerItem } from "@/components/media-viewer/media-viewer";
import {
	MediaViewer,
	VIEWER_THUMB,
	ViewerTrigger,
} from "@/components/media-viewer/media-viewer";

import { storedPicture } from "./news/news-logic";
import { PhotoRing } from "./photo-ring";
import { clamp, photoAlt } from "./photo-ring-math";
import type { PostAttachment } from "./types";
import "./post-photos.css";

/** The ring holds this many: the rest open from the viewer ("+N"). */
const RING_MAX = 8;

/** The photos the site may draw: its own stored pictures only. */
export function drawablePhotos(
	attachments: PostAttachment[] | undefined
): PostAttachment[] {
	return (attachments ?? []).flatMap((a) => {
		const url = storedPicture(a.url);
		if (!url) {
			return [];
		}
		const thumb = storedPicture(a.thumbUrl) ?? url;
		return [{ ...a, thumbUrl: thumb, url }];
	});
}

/** A post's photos, above its text. Nothing when it has none. */
export function PostPhotos({
	attachments,
	className,
}: {
	attachments: PostAttachment[] | undefined;
	className?: string;
}) {
	const photos = useMemo(() => drawablePhotos(attachments), [attachments]);
	const items = useMemo(
		() =>
			photos.map(
				(photo, i): ViewerItem => ({
					id: photo.id,
					src: photo.url,
					thumb: photo.thumbUrl,
					width: photo.width || undefined,
					height: photo.height || undefined,
					alt: photoAlt(photo, i, photos.length),
					caption: photo.alt?.trim() || undefined,
				})
			),
		[photos]
	);
	const [open, setOpen] = useState(false);
	const [value, setValue] = useState<string | undefined>();
	if (photos.length === 0) {
		return null;
	}
	const ring = photos.slice(0, RING_MAX);
	const shown = value ? photos.findIndex((p) => p.id === value) : -1;
	return (
		<div className={className}>
			<MediaViewer
				items={items}
				onOpenChange={setOpen}
				onValueChange={setValue}
				open={open}
				value={value}
			>
				{photos.length === 1 && photos[0] ? (
					<SinglePhoto photo={photos[0]} />
				) : (
					<PhotoRing
						closedOn={open || shown < 0 ? undefined : shown}
						more={photos.length - ring.length}
						onOpen={(index) => {
							setValue(photos[index]?.id);
							setOpen(true);
						}}
						photos={ring}
					/>
				)}
			</MediaViewer>
		</div>
	);
}

function SinglePhoto({ photo }: { photo: PostAttachment }) {
	const ratio = clamp(
		photo.width > 0 ? photo.height / photo.width : 0.5625,
		0.5,
		1.25
	);
	return (
		<ViewerTrigger
			aria-label={`Open ${photoAlt(photo, 0, 1)}`}
			className="block w-full overflow-hidden rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
			itemId={photo.id}
			style={{
				aspectRatio: `${1 / ratio}`,
				backgroundColor: photo.color ?? "var(--muted)",
			}}
		>
			{(imageRef) => (
				// biome-ignore lint/performance/noImgElement: stored pictures on media.titan.tf; no next/image loader
				<img
					alt={photo.alt ?? ""}
					className={`size-full object-cover ${VIEWER_THUMB}`}
					decoding="async"
					draggable={false}
					height={photo.height}
					loading="lazy"
					ref={imageRef}
					src={photo.thumbUrl}
					width={photo.width}
				/>
			)}
		</ViewerTrigger>
	);
}
