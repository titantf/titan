"use client";

import { cn } from "@hype/ui/lib/utils";
import { useState } from "react";

import { Settled } from "@/components/site/settled";
import { mapSources } from "@/lib/art-src";

import { type ModeKey, mapPictureUrl } from "./modes";
import { useMapCovers } from "./use-map-thumbnails";

const NO_COVERS: ReadonlyMap<string, string> = new Map();

/**
 * The picture of a map by its name, the one way to draw a map outside its own
 * page (#1617): its cover from the maps database, else its mode's cover, also
 * when the cover does not load. A plain plate holds its place until the covers
 * are here. Size it with `className`; `height` and `width` are its shape.
 */
export function MapPicture({
	className,
	cover,
	first = false,
	height = 360,
	map,
	mode,
	px = 400,
	width = 640,
}: {
	className?: string;
	/** The picture, when the page has it already (sent with a server). */
	cover?: string;
	/**
	 * The large picture at the top of its page: it loads before the rest. Give
	 * its `cover` too, else it still waits for the covers.
	 */
	first?: boolean;
	height?: number;
	map: string | null | undefined;
	/** The mode of a map whose name does not tell it. */
	mode?: ModeKey;
	/** About how wide it is drawn, in CSS pixels: a small one loads a small file. */
	px?: number;
	width?: number;
}) {
	const { covers, ready } = useMapCovers(!cover);
	const [failed, setFailed] = useState<string | null>(null);
	const box = cn("bg-muted object-cover", className);
	const wanted = cover || (ready ? mapPictureUrl(covers, map, mode) : null);
	if (!wanted) {
		return (
			<span
				aria-hidden="true"
				className={cn("block", box)}
				data-map-picture="loading"
			/>
		);
	}
	const src = wanted === failed ? mapPictureUrl(NO_COVERS, map, mode) : wanted;
	return (
		<Settled>
			{/* biome-ignore lint/performance/noImgElement: map pictures live on media.titan.tf or a host staff choose */}
			<img
				alt=""
				className={box}
				data-map-picture=""
				decoding="async"
				fetchPriority={first ? "high" : undefined}
				height={height}
				loading={first ? "eager" : "lazy"}
				ref={(img) => {
					// A load error is no user interaction, so it is listened for here;
					// it may also have failed before the ref ran.
					if (!img) {
						return;
					}
					const fail = () => setFailed(wanted);
					if (img.complete && img.naturalWidth === 0 && img.currentSrc) {
						fail();
					}
					img.addEventListener("error", fail);
					return () => img.removeEventListener("error", fail);
				}}
				{...mapSources(src, px)}
				width={width}
			/>
		</Settled>
	);
}
