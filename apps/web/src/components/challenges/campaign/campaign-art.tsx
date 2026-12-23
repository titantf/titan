"use client";

import { bannerImage } from "@hype/contracts/challenges";
import { cn } from "@hype/ui/lib/utils";
import { LockIcon } from "lucide-react";
import { useState } from "react";

import type { HubCategory, HubSet } from "../types";

/** The art of a campaign: its own picture, else its group's, else null. */
export const artOf = (category: HubCategory, set: HubSet): string | null =>
	bannerImage(set.image ?? "") ?? bannerImage(category.banner);

/**
 * A campaign's picture, cropped to its box. A picture that fails to load
 * leaves the tinted box (no stand-in art).
 */
export function CampaignArt({
	src,
	className,
	eager = false,
}: {
	src: string | null;
	className?: string;
	eager?: boolean;
}) {
	const [broken, setBroken] = useState<string | null>(null);
	return (
		<span className={cn("block overflow-hidden bg-tint-strong", className)}>
			{src && broken !== src ? (
				// biome-ignore lint/performance/noImgElement: legacy banners live on many hosts
				// biome-ignore lint/correctness/useImageSize: sized by its box
				// biome-ignore lint/a11y/noNoninteractiveElementInteractions: onError is a load event (hides broken art), not a user interaction
				<img
					alt=""
					className="size-full object-cover"
					decoding="async"
					loading={eager ? "eager" : "lazy"}
					onError={() => setBroken(src)}
					src={src}
				/>
			) : null}
		</span>
	);
}

/** The square art of a campaign row, with a lock while it waits. */
export function CampaignThumb({
	src,
	locked,
	className,
}: {
	src: string | null;
	locked: boolean;
	className?: string;
}) {
	return (
		<span className={cn("relative block shrink-0", className)}>
			<CampaignArt className="size-full rounded-md" src={src} />
			{locked ? (
				<span className="absolute inset-0 flex items-center justify-center rounded-md bg-black/55 text-white">
					<LockIcon aria-hidden="true" className="size-4" />
				</span>
			) : null}
		</span>
	);
}
