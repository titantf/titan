"use client";

import { useEffect, useRef, useState } from "react";

/**
 * An entry's cover picture. One that fails to load (a banner whose host is
 * gone) is taken out, so the card or the page falls back to its no-cover
 * look and never shows a broken picture.
 */
export function CoverImage({
	alt,
	className,
	height,
	priority = false,
	src,
	width,
}: {
	alt: string;
	className?: string;
	height: number;
	/** First screen: load eagerly. */
	priority?: boolean;
	src: string;
	width: number;
}) {
	const ref = useRef<HTMLImageElement>(null);
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		const img = ref.current;
		if (!img) {
			return;
		}
		const fail = () => setFailed(true);
		img.addEventListener("error", fail);
		// A picture can fail before the page is interactive, with no event left
		// to hear: ask again once, off screen, and trust that answer.
		const probe = new Image();
		if (img.complete && img.naturalWidth === 0) {
			probe.addEventListener("error", fail);
			probe.src = img.currentSrc || img.src;
		}
		return () => {
			img.removeEventListener("error", fail);
			probe.removeEventListener("error", fail);
		};
	}, []);
	if (failed) {
		return null;
	}
	return (
		// biome-ignore lint/performance/noImgElement: covers live on the API's media route and staff banner hosts (no next/image loader)
		<img
			alt={alt}
			className={className}
			decoding="async"
			fetchPriority={priority ? "high" : undefined}
			height={height}
			loading={priority ? "eager" : "lazy"}
			ref={ref}
			src={src}
			width={width}
		/>
	);
}
