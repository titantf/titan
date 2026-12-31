import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { EarlyPicture } from "@/components/site/early-picture";
import { bannerSrc } from "@/lib/art-src";
import { cssUrl } from "@/lib/css-url";

import { coverGradient } from "./utils";

/** The width of a banner across a page, and of one on a card (CSS pixels). */
const PAGE_PX = 960;
const CARD_PX = 380;

/**
 * Banner image (https only, validated server-side) over the event's own
 * gradient: with no banner, or one whose host has dropped it, the gradient is
 * the cover instead of an empty box.
 */
export function EventBanner({
	event,
	className,
	children,
	priority = false,
	px = priority ? PAGE_PX : CARD_PX,
}: {
	event: { banner: string; id: string };
	className?: string;
	children?: ReactNode;
	/**
	 * Hero / LCP banner: preload it (a CSS background is invisible to the
	 * browser's preload scanner).
	 */
	priority?: boolean;
	/** How wide it is drawn, so it gets a picture of that size (#1459). */
	px?: number;
}) {
	const banner = event.banner ? bannerSrc(event.banner, px * 2) : "";
	const gradient = coverGradient(event.id);
	const backgroundImage = banner ? `${cssUrl(banner)}, ${gradient}` : gradient;
	return (
		<div
			className={cn(
				"relative overflow-hidden bg-center bg-cover bg-muted",
				className
			)}
			style={{ backgroundImage }}
		>
			{priority && banner ? <EarlyPicture src={banner} /> : null}
			{children}
		</div>
	);
}

export function LiveBadge({ className }: { className?: string }) {
	return (
		<span
			className={cn(
				"inline-flex items-center gap-1.5 rounded-full bg-red-600 px-2 py-0.5 font-semibold text-[10px] text-white uppercase tracking-wider",
				className
			)}
		>
			<span className="relative flex size-1.5">
				<span className="absolute inline-flex size-full animate-ping rounded-full bg-white opacity-75 motion-reduce:hidden" />
				<span className="relative inline-flex size-1.5 rounded-full bg-white" />
			</span>
			Live
		</span>
	);
}
