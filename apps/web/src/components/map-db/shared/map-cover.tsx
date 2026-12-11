"use client";

import type { MapMode, MapShot } from "@hype/contracts/maps";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { useState } from "react";

import { ModeChip } from "./mode-chip";

const HEX_COLOUR = /^#[0-9a-f]{6}$/iu;

/** The shot's average colour when it is a valid `#rrggbb`, else null. */
export function safeTint(tint: string | null | undefined): string | null {
	return tint && HEX_COLOUR.test(tint) ? tint : null;
}

/**
 * A map's cover picture filling its box (set the size or aspect with
 * `className`). The shot's average colour is painted while the picture
 * loads. Without a picture, or when it fails to load: a calm muted plate
 * with the map's title. The mode chip sits top left; `children` adds more
 * overlays (they sit inside the box, position them yourself).
 */
export function MapCover({
	shot,
	mode,
	title,
	className,
	chip = true,
	fallbackTitle = true,
	eager = false,
	children,
}: {
	shot: MapShot | null;
	mode: MapMode;
	title: string;
	className?: string;
	chip?: boolean;
	/** Print the title on the plate when there is no picture. */
	fallbackTitle?: boolean;
	/** Load at once (first row on screen) instead of lazily. */
	eager?: boolean;
	children?: ReactNode;
}) {
	const [failedUrl, setFailedUrl] = useState<string | null>(null);
	const picture = shot && shot.url !== failedUrl ? shot : null;
	const tint = safeTint(picture?.tint);
	return (
		<div
			className={cn("relative overflow-hidden bg-muted", className)}
			style={tint ? { backgroundColor: tint } : undefined}
		>
			{picture ? (
				// biome-ignore lint/performance/noImgElement: map pictures come from media.titan.tf and staff-pasted hosts
				<img
					alt=""
					className="absolute inset-0 size-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.03]"
					decoding="async"
					height={picture.height || 540}
					loading={eager ? "eager" : "lazy"}
					ref={(img) => {
						// A load error is no user interaction, so it is listened
						// for here; it may also have failed before the ref ran.
						if (!img) {
							return;
						}
						const fail = () => setFailedUrl(picture.url);
						if (img.complete && img.naturalWidth === 0) {
							fail();
						}
						img.addEventListener("error", fail);
						return () => img.removeEventListener("error", fail);
					}}
					src={picture.url}
					width={picture.width || 960}
				/>
			) : null}
			{!picture && fallbackTitle ? (
				<div className="absolute inset-0 flex items-center justify-center p-4">
					<span className="line-clamp-2 text-balance text-center font-display font-extrabold text-foreground/55 text-xl uppercase leading-none sm:text-2xl">
						{title}
					</span>
				</div>
			) : null}
			{chip ? (
				<ModeChip className="absolute top-2 left-2" mode={mode} onMedia />
			) : null}
			{children}
		</div>
	);
}
