"use client";

import { cn } from "@hype/ui/lib/utils";

import { useSeasonDecor } from "@/hooks/use-seasonal-theme";

/**
 * A thin cap of snow resting on the top edge of a card (portfolio-dex
 * SeasonalCardAccent). Drop it inside any `relative` card: it follows the
 * card's top corners and never takes pointer events.
 */
export function SnowCap({ className }: { className?: string }) {
	const season = useSeasonDecor();
	if (season !== "christmas") {
		return null;
	}
	return (
		<span
			aria-hidden="true"
			className={cn(
				"pointer-events-none absolute inset-x-0 top-0 z-10 block h-2.5 overflow-hidden rounded-t-[inherit]",
				className
			)}
			data-season-decor=""
		>
			<svg
				aria-hidden="true"
				className="block h-full w-full drop-shadow-[0_1px_0.5px_var(--season-snow-shade)]"
				preserveAspectRatio="none"
				viewBox="0 0 100 10"
			>
				<path
					d="M0 0 H100 V3 Q96 7 92 4 Q87 8 81 4.5 Q76 7.5 70 4 Q64 8 58 4.5 Q52 7 47 4 Q41 8.5 35 4.5 Q29 7 24 4 Q18 8 12 4.5 Q6 7.5 0 4 Z"
					fill="var(--season-snow-cap)"
				/>
			</svg>
		</span>
	);
}
