"use client";

import { ExternalLinkIcon, FlagIcon, LinkIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import type { ViewerItem } from "@/components/media-viewer/media-viewer";
import {
	MediaViewer,
	VIEWER_BUTTON,
} from "@/components/media-viewer/media-viewer";
import { toast } from "@/lib/toast";

import type { GalleryImage, GallerySetId } from "./types";
import { imageSrc, titleOf, whenLabel } from "./wall-layout";

async function copyLink() {
	try {
		await navigator.clipboard.writeText(window.location.href);
		toast.success("Link copied.");
	} catch {
		toast.error("Could not copy the link.");
	}
}

/**
 * A gallery picture as a viewer item: the 1600 px file, its title and date.
 * A date alone is not a caption: it shows only after a title.
 */
export function galleryItem(
	image: GalleryImage,
	base: string,
	set: GallerySetId
): ViewerItem {
	const title = titleOf(image.name);
	return {
		id: image.id,
		src: imageSrc(base, set, image.id, 1600),
		thumb: imageSrc(base, set, image.id, 480),
		width: image.width,
		height: image.height,
		alt: title ?? whenLabel(image),
		caption: title ?? undefined,
		meta: title ? whenLabel(image) : undefined,
	};
}

/**
 * The gallery's viewer around its wall (`children`, whose tiles are
 * `ViewerTrigger`s). Arrow keys, the side buttons or a swipe go to the
 * neighbours; Esc closes. The open picture has buttons to copy its link
 * (the address has `?photo=`), open the full-size file and report it.
 */
export function Lightbox({
	images,
	set,
	base,
	total,
	open,
	openId,
	onOpenChange,
	onOpenIdChange,
	reportHref,
	children,
}: {
	images: GalleryImage[];
	set: GallerySetId;
	base: string;
	/** Pictures in this view, loaded or not ("12 of 1,574"). */
	total: number;
	open: boolean;
	openId: string | null;
	onOpenChange: (open: boolean) => void;
	onOpenIdChange: (id: string) => void;
	/** Where "Report" goes for a picture (a support form with the id). */
	reportHref?: (image: GalleryImage) => Route;
	children: ReactNode;
}) {
	const byId = new Map(images.map((image) => [image.id, image]));
	return (
		<MediaViewer
			actions={(item) => {
				const image = byId.get(item.id);
				return (
					<>
						<button
							aria-label="Copy link"
							className={VIEWER_BUTTON}
							onClick={copyLink}
							title="Copy link"
							type="button"
						>
							<LinkIcon aria-hidden="true" />
						</button>
						<a
							aria-label="Open original"
							className={VIEWER_BUTTON}
							href={item.src}
							rel="noopener"
							target="_blank"
							title="Open original"
						>
							<ExternalLinkIcon aria-hidden="true" />
						</a>
						{image && reportHref ? (
							<Link
								aria-label="Report"
								className={VIEWER_BUTTON}
								href={reportHref(image)}
								title="Report"
							>
								<FlagIcon aria-hidden="true" />
							</Link>
						) : null}
					</>
				);
			}}
			items={images.map((image) => galleryItem(image, base, set))}
			onOpenChange={onOpenChange}
			onValueChange={onOpenIdChange}
			open={open}
			total={total}
			value={openId ?? undefined}
		>
			{children}
		</MediaViewer>
	);
}
