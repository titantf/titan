"use client";

import {
	MediaViewer,
	VIEWER_THUMB,
	ViewerTrigger,
} from "@/components/media-viewer/media-viewer";

import type { DownloadPreview as Preview } from "./types";

/**
 * A download's picture, small on the card; a click opens it in the site's
 * image viewer (Esc or the close button shuts it).
 */
export function DownloadPreview({
	name,
	preview,
}: {
	name: string;
	preview: Preview;
}) {
	const id = `preview-${preview.src}`;
	return (
		<MediaViewer
			items={[
				{
					id,
					src: preview.src,
					width: preview.width,
					height: preview.height,
					alt: preview.alt,
					caption: name,
					matte: true,
				},
			]}
		>
			<ViewerTrigger
				aria-label={`Open the ${name} preview`}
				className="ring-border focus-visible:ring-ring relative size-28 shrink-0 overflow-hidden rounded-lg bg-white ring-1 outline-none focus-visible:ring-2"
				itemId={id}
			>
				{(imageRef) => (
					// biome-ignore lint/performance/noImgElement: a static file in public/, shown as it downloads
					<img
						alt={preview.alt}
						className={`size-full object-contain ${VIEWER_THUMB}`}
						decoding="async"
						height={preview.height}
						loading="lazy"
						ref={imageRef}
						src={preview.src}
						width={preview.width}
					/>
				)}
			</ViewerTrigger>
		</MediaViewer>
	);
}
