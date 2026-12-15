"use client";

import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import { type CSSProperties, useState } from "react";

import { useHydrated } from "@/hooks/use-hydrated";

/** The 2026 accent hues, one per piece in turn. */
const HUES = [
	"oklch(0.831 0.139 72)",
	"oklch(0.699 0.226 351.9)",
	"oklch(0.674 0.289 320.6)",
	"oklch(0.649 0.189 276)",
	"oklch(0.878 0.138 202.9)",
	"oklch(0.896 0.184 152.9)",
	"oklch(0.938 0.2 122.8)",
];

interface Piece {
	round: boolean;
	style: CSSProperties;
}

function seed(count: number, spread: number): Piece[] {
	return Array.from({ length: count }, (_, i) => {
		const angle = (360 / count) * i + (Math.random() * 2 - 1) * 14;
		const rad = (angle * Math.PI) / 180;
		const dist = spread * (0.55 + Math.random() * 0.6);
		return {
			round: i % 3 === 0,
			style: {
				"--c": HUES[i % HUES.length],
				"--x": `${(Math.cos(rad) * dist).toFixed(1)}px`,
				"--y": `${(Math.sin(rad) * dist).toFixed(1)}px`,
				"--fall": `${(spread * (0.35 + Math.random() * 0.35)).toFixed(1)}px`,
				"--r": `${Math.round((Math.random() * 2 - 1) * 540)}deg`,
				"--d": `${Math.round(900 + Math.random() * 500)}ms`,
				"--delay": `${Math.round(Math.random() * 90)}ms`,
			} as CSSProperties,
		};
	});
}

/**
 * A one-off burst of confetti in the accent hues, thrown out from the
 * centre of its (relative) parent and falling away. It plays once when it
 * mounts; give it a new `key` to play again. Decorative only. Styles:
 * `.confetti` in micro.css. Reduced motion: nothing shows. The pieces are
 * random, so a burst in server-rendered HTML (the profile birthday banner)
 * waits for hydration instead of rendering pieces the client cannot match.
 */
export function ConfettiBurst({
	count = 22,
	spread = 120,
	className,
}: {
	count?: number;
	spread?: number;
	className?: string;
}) {
	const [pieces] = useState(() => seed(count, spread));
	const hydrated = useHydrated();
	return (
		<span
			aria-hidden="true"
			className={cn("confetti", className)}
			data-small={spread < 60 ? "" : undefined}
		>
			{(hydrated ? pieces : []).map((p, i) => (
				<i
					data-round={p.round ? "" : undefined}
					// biome-ignore lint/suspicious/noArrayIndexKey: a fixed set of pieces
					key={i}
					style={p.style}
				/>
			))}
		</span>
	);
}

/** A reward toast's icon: the success tick with a small burst behind it. */
export function RewardIcon() {
	return (
		// The same round badge as every other toast (`.cn-toast-badge`).
		<span className="cn-toast-badge">
			<ConfettiBurst count={10} spread={26} />
			<CheckIcon className="relative" strokeWidth={3} />
		</span>
	);
}
