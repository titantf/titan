"use client";

import { cn } from "@hype/ui/lib/utils";
import { lazy, type ReactElement, type RefObject, Suspense } from "react";

import { coin3dOf } from "@/components/core/coin/coin-art";

import { artTone } from "./art-tone";

// The 3D coin of the coinflip page (#1925), loaded with the first item that is
// a coin. `lazy`, not `dynamic`: the item's picture stands in for it.
const Coin3D = lazy(() =>
	import("@/components/core/coin/coin-3d").then((m) => ({ default: m.Coin3D }))
);

/** The item's own picture; of a currency, the 3D coin with that picture as
 * its still. A plain element, as the hover card puts its handlers on it. */
export function itemPhoto({
	alt,
	className,
	imgRef,
	onError,
	priority,
	shown,
	size,
	src,
	turning,
}: {
	alt: string;
	className?: string;
	imgRef: RefObject<HTMLImageElement | null>;
	onError: () => void;
	priority: boolean;
	/** The file that loads: `src`, or a smaller copy of it. */
	shown: string;
	size: number;
	src: string;
	turning?: boolean;
}): ReactElement {
	const coin = coin3dOf(src);
	const picture = (
		// biome-ignore lint/performance/noImgElement: legacy item art is static and served as-is from /assets (no next/image loader)
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: onError is a load event (default picture), not a user interaction
		<img
			alt={alt}
			className={cn("size-full object-contain", !coin && className)}
			data-tone={artTone(src)}
			decoding="async"
			fetchPriority={priority ? "high" : undefined}
			height={size}
			loading={priority ? "eager" : "lazy"}
			onError={onError}
			ref={imgRef}
			src={shown}
			width={size}
		/>
	);
	if (!coin) {
		return picture;
	}
	return (
		<span className={cn("block size-full select-none", className)}>
			<Suspense fallback={picture}>
				<Coin3D
					currency={coin}
					size={size}
					still={picture}
					turn={turning ? "always" : "hover"}
				/>
			</Suspense>
		</span>
	);
}
