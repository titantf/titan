"use client";

/**
 * The reveal in the item-found window: the item drops onto a pool of light in
 * its quality colour, with rays turning slowly behind it, and the name rises
 * in under it. Rarer items get more: Rare and Epic get stronger rays; Legendary
 * and up get a second ray layer turning the other way and a ring that bursts
 * out once when the item lands. Mythic's rays cycle pink, yellow and blue, like
 * its frame on the old site.
 *
 * `rays={false}` (the new items window, #771): only the pool of light, the
 * drop and the ring, no sunburst behind the item.
 *
 * Plain CSS (tw-animate and arbitrary animations), no motion library. With
 * reduced motion nothing turns or flies: the item and the rays just show.
 */
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties, ReactNode } from "react";

import { normalizeQuality, qualityColor } from "@/lib/items";

type Tier = 1 | 2 | 3;

const TIER_2 = new Set(["Rare", "Epic"]);

/** 1: Common, Uncommon. 2: Rare, Epic. 3: Legendary and everything above. */
export function revealTier(quality: string | null | undefined): Tier {
	const q = normalizeQuality(quality) ?? "Common";
	if (q === "Common" || q === "Uncommon") {
		return 1;
	}
	return TIER_2.has(q) ? 2 : 3;
}

const RAY_MASK =
	"radial-gradient(circle at center, black 14%, rgb(0 0 0 / 0.55) 38%, transparent 70%)";

function rays(quality: string | null | undefined, strength: number): string {
	if (normalizeQuality(quality) === "Mythic") {
		return "repeating-conic-gradient(from 0deg, rgb(255 102 217 / 0.5) 0deg 6deg, transparent 6deg 15deg, rgb(255 255 51 / 0.45) 15deg 21deg, transparent 21deg 30deg, rgb(51 204 255 / 0.5) 30deg 36deg, transparent 36deg 45deg)";
	}
	const ray = `color-mix(in oklab, ${qualityColor(quality)} ${strength}%, transparent)`;
	return `repeating-conic-gradient(from 0deg, ${ray} 0deg 6deg, transparent 6deg 15deg)`;
}

const RAY_STRENGTH: Record<Tier, number> = { 1: 28, 2: 48, 3: 62 };

/** The item, landing on its light. `children` is the item tile. */
export function ItemReveal({
	quality,
	children,
	size = 168,
	rays: withRays = true,
}: {
	quality: string | null | undefined;
	children: ReactNode;
	size?: number;
	/** The turning rays behind the item (off: light, drop and ring only). */
	rays?: boolean;
}) {
	const tier = revealTier(quality);
	const color = qualityColor(quality);
	const stage = Math.round(size * 1.7);
	return (
		<div
			className="relative flex items-center justify-center"
			style={{ height: stage, maxWidth: "100%", width: stage } as CSSProperties}
		>
			{/* Pool of light under the item. */}
			<span
				aria-hidden="true"
				className="fade-in-0 absolute inset-0 animate-in rounded-full duration-500 motion-reduce:animate-none"
				style={{
					background: `radial-gradient(circle at center, color-mix(in oklab, ${color} ${tier === 1 ? 26 : 40}%, transparent) 0%, transparent 62%)`,
				}}
			/>
			{/* Rays. */}
			{withRays ? (
				<span
					aria-hidden="true"
					className="absolute inset-0 animate-spin rounded-full motion-reduce:animate-none"
					style={{
						animationDuration: "56s",
						background: rays(quality, RAY_STRENGTH[tier]),
						mask: RAY_MASK,
						WebkitMask: RAY_MASK,
					}}
				/>
			) : null}
			{tier === 3 ? (
				<>
					{withRays ? (
						<span
							aria-hidden="true"
							className="absolute inset-[12%] animate-spin rounded-full motion-reduce:animate-none"
							style={{
								animationDirection: "reverse",
								animationDuration: "80s",
								background: rays(quality, 40),
								mask: RAY_MASK,
								WebkitMask: RAY_MASK,
							}}
						/>
					) : null}
					{/* A ring that bursts out once as the item lands, then is gone. */}
					<span
						aria-hidden="true"
						className="absolute animate-ping rounded-full motion-reduce:hidden"
						style={{
							animationDuration: "900ms",
							animationFillMode: "forwards",
							animationIterationCount: 1,
							boxShadow: `0 0 0 3px ${color}`,
							height: size * 0.9,
							width: size * 0.9,
						}}
					/>
				</>
			) : null}
			{/* The item drops in, overshoots a little and settles. */}
			<span
				className="fade-in-0 zoom-in-50 slide-in-from-top-6 relative animate-in duration-500 motion-reduce:animate-none"
				style={{
					animationDelay: "120ms",
					animationFillMode: "both",
					animationTimingFunction: "cubic-bezier(0.34, 1.56, 0.64, 1)",
				}}
			>
				{children}
			</span>
		</div>
	);
}

/** Text under the item that rises in after it lands. */
export function RevealLine({
	children,
	delay = 380,
	className,
}: {
	children: ReactNode;
	delay?: number;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"fade-in-0 slide-in-from-bottom-2 animate-in duration-300 motion-reduce:animate-none",
				className
			)}
			style={{ animationDelay: `${delay}ms`, animationFillMode: "both" }}
		>
			{children}
		</div>
	);
}

/** The quality as a filled pill in its colour, its word dark in light mode. */
export function QualityPill({
	quality,
}: {
	quality: string | null | undefined;
}) {
	const color = qualityColor(quality);
	return (
		<span
			className="inline-flex h-5 items-center rounded-full px-2 font-display font-extrabold text-[10px] uppercase tracking-[0.08em]"
			style={{
				background: `color-mix(in oklab, ${color} 26%, transparent)`,
				color: `light-dark(color-mix(in oklab, ${color} 55%, black), color-mix(in oklab, ${color} 70%, white))`,
			}}
		>
			{normalizeQuality(quality) ?? "Item"}
		</span>
	);
}
