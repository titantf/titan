// A traded TF2 item in the site's item frame: the picture Steam or the
// catalog hands over, on the fade into the item's own quality colour. A
// painted item carries its paint as a dot, as Tf2ItemTile draws it.

import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";

import { useIsSample } from "@/components/site/skullet";

import { paintCss } from "../paints";
import { TF2_UNIQUE } from "./qualities";

export function TradeTile({
	className,
	paint,
	src,
	tone = TF2_UNIQUE,
}: {
	className?: string;
	/** The paint on it, as 0xRRGGBB. */
	paint?: number;
	/** The picture's own address. */
	src: string;
	/** The item's quality colour; the yellow of a Unique when left out. */
	tone?: string;
}) {
	// A skeleton's sample tile is measured, never drawn: it loads no picture.
	const sample = useIsSample();
	return (
		<span
			className={cn(
				"item-frame relative flex aspect-square w-full items-center justify-center overflow-hidden p-1.5",
				className
			)}
			style={{ "--q": tone } as CSSProperties}
		>
			{sample || src === "" ? null : (
				// biome-ignore lint/performance/noImgElement: Steam's item pictures come from its own CDN at a fixed size (no next/image loader)
				<img
					alt=""
					className="size-full object-contain"
					decoding="async"
					height={96}
					loading="lazy"
					src={src}
					width={96}
				/>
			)}
			{paint === undefined ? null : (
				<span
					aria-hidden
					className="absolute top-1 right-1 size-3 rounded-full ring-2 ring-background"
					style={{ backgroundColor: paintCss(paint) }}
				/>
			)}
		</span>
	);
}
