// A TF2 item in the site's item frame: the backpack icon over the fade into
// TF2's own item colour (the yellow of a Unique). A painted item carries its
// paint as a dot.

import { DEFAULT_ASSET_BASE, iconUrl } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";

import { useIsSample } from "@/components/site/skullet";

import { paintCss } from "./paints";

/** TF2's Unique yellow, the colour of every item that is not special. */
const TF2_UNIQUE = "#e7b53b";

const FRAME = { "--q": TF2_UNIQUE } as CSSProperties;

export function Tf2ItemTile({
	className,
	icon,
	paint,
}: {
	className?: string;
	/** Backpack icon, as the catalog names it. */
	icon: string;
	/** The paint on it, as 0xRRGGBB. */
	paint?: number;
}) {
	// A skeleton's sample tile is measured, never drawn: it loads no icon.
	const sample = useIsSample();
	return (
		<span
			className={cn(
				"item-frame relative flex aspect-square w-full items-center justify-center overflow-hidden p-1.5",
				className
			)}
			style={FRAME}
		>
			{sample ? null : (
				// biome-ignore lint/performance/noImgElement: TF2 icons are static and served as they are from /assets (no next/image loader)
				<img
					alt=""
					className="size-full object-contain"
					decoding="async"
					height={96}
					loading="lazy"
					src={iconUrl(DEFAULT_ASSET_BASE, icon)}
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

/** The frame of a slot nothing is in. */
export function Tf2EmptyTile({ children }: { children?: React.ReactNode }) {
	return (
		<span className="flex aspect-square w-full items-center justify-center rounded-[min(16%,15px)] bg-muted text-muted-foreground">
			{children}
		</span>
	);
}
