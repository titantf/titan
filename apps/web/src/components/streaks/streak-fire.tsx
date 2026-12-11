"use client";

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import { streakFlame, streakIntensity, streakTier } from "./streak-tiers";

/**
 * Fire behind an avatar for a streak: one flame in the tier's colour that
 * wraps the top of the avatar and rises above it, taller as the streak grows
 * (drawn by flame-renderer.ts). It sizes itself to the avatar it wraps.
 * Nothing for 0 or 1 day. Styles: streak-fire.css.
 */
export function StreakFire({
	days,
	children,
	className,
}: {
	days: number;
	/** No longer used: the fire measures the avatar itself. */
	size?: number;
	children: ReactNode;
	className?: string;
}) {
	const tier = streakTier(days);
	const intensity = streakIntensity(days);
	const canvas = useRef<HTMLCanvasElement>(null);
	// No WebGL here: the CSS shows a still glow instead of the flame.
	const [plain, setPlain] = useState(false);
	const tierId = tier?.id;
	useEffect(() => {
		const el = canvas.current;
		const look = streakFlame(intensity);
		if (!(el && look && tierId)) {
			return;
		}
		// The renderer comes as its own chunk, so pages with avatars do not
		// carry it until a flame is lit.
		let stop: (() => void) | undefined;
		let gone = false;
		import("./flame-renderer")
			.then(({ mountFlame }) => {
				if (!gone) {
					stop = mountFlame(el, look, () => setPlain(true));
				}
			})
			.catch(() => setPlain(true));
		return () => {
			gone = true;
			stop?.();
		};
	}, [intensity, tierId]);
	return (
		<div className={cn("relative inline-flex shrink-0", className)}>
			{tier && intensity !== "none" ? (
				<div
					aria-hidden="true"
					className="streak-fire"
					data-intensity={intensity}
					data-plain={plain ? "" : undefined}
					data-streak-tier={tier.id}
				>
					<canvas className="streak-fire__flame" ref={canvas} />
				</div>
			) : null}
			<div className="relative z-10">{children}</div>
		</div>
	);
}
