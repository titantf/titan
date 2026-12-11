"use client";

// The player's own page background behind every page: the still they made
// in Easy SFM, held still while the page scrolls, under a veil of the page
// colour so text on it stays readable. Off with the quiet look.

import { cn } from "@hype/ui/lib/utils";
import { useState } from "react";
import type { Dim } from "./page-background-store";
import { usePageBackground } from "./page-background-store";

/** How much of the page colour lies over the whole picture. */
const VEIL: Readonly<Record<Dim, string>> = {
	high: "opacity-75",
	low: "opacity-30",
	mid: "opacity-55",
};

export function PageBackgroundLayer() {
	const { dim, url } = usePageBackground();
	// The picture comes in once it has loaded, never half drawn.
	const [shown, setShown] = useState<string | null>(null);
	if (!url) {
		return null;
	}
	return (
		<div
			aria-hidden
			className="pointer-events-none fixed inset-0 -z-10 overflow-hidden [[data-quiet]_&]:hidden"
			data-page-background=""
		>
			{/* biome-ignore lint/performance/noImgElement: a blob URL from this browser, not a Next image. */}
			<img
				alt=""
				className={cn(
					"size-full object-cover transition-opacity duration-700 ease-out",
					shown === url ? "opacity-100" : "opacity-0"
				)}
				height={1440}
				ref={(img) => {
					// Shown once decoded; a picture that can't be read stays hidden.
					img
						?.decode()
						.then(() => setShown(url))
						.catch(() => undefined);
				}}
				src={url}
				width={2560}
			/>
			<div className={cn("absolute inset-0 bg-background", VEIL[dim])} />
			{/* Deeper towards the foot of the window, where long pages run on. */}
			<div className="absolute inset-0 bg-linear-to-b from-35% from-transparent to-background/85" />
		</div>
	);
}
