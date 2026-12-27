"use client";

import {
	MediaViewer,
	VIEWER_THUMB,
	ViewerTrigger,
} from "@/components/media-viewer/media-viewer";

interface SubmissionImage {
	description: string;
	id: string;
	title: string;
	url: string;
}

/**
 * A submission's screenshots in a sideways row; each opens the site's image
 * viewer, where the others are a swipe or an arrow key away.
 */
export function SubmissionImages({ images }: { images: SubmissionImage[] }) {
	return (
		<MediaViewer
			items={images.map((img) => ({
				id: img.id,
				src: img.url,
				alt: img.title,
				caption:
					[img.title, img.description].filter(Boolean).join(". ") || undefined,
			}))}
		>
			<div className="-mx-1 -mt-1 flex snap-x scroll-px-1 gap-3 overflow-x-auto px-1 pt-1 pb-2">
				{images.map((img) => (
					<figure
						className="w-full max-w-xl shrink-0 snap-start space-y-1"
						key={img.id}
					>
						<ViewerTrigger
							aria-label={img.title ? `Open ${img.title}` : "Open screenshot"}
							className="block w-full overflow-hidden rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
							itemId={img.id}
						>
							{(imageRef) => (
								// biome-ignore lint/performance/noImgElement: arbitrary user-provided image hosts
								<img
									alt={img.title}
									className={`aspect-video w-full bg-card object-cover ${VIEWER_THUMB}`}
									height={720}
									loading="lazy"
									ref={imageRef}
									src={img.url}
									width={1280}
								/>
							)}
						</ViewerTrigger>
						{img.title || img.description ? (
							<figcaption className="text-muted-foreground text-xs">
								<span className="font-medium text-foreground">{img.title}</span>{" "}
								{img.description}
							</figcaption>
						) : null}
					</figure>
				))}
			</div>
		</MediaViewer>
	);
}
