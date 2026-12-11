"use client";

// Drawing helpers of the Christmas Season reward art: a seeded random for
// scattered snow and lights, ids unique per drawing, a point on a circle, and
// the stand-in avatar the frames sit around.
import { useId } from "react";

/**
 * The point at `angle` (radians) on a circle, to 0.01 of a unit. Math.cos and
 * Math.sin may differ in the last digits between the server's engine and the
 * browser's; rounded, the server HTML and the hydrated attributes match.
 */
export function onCircle(cx: number, cy: number, r: number, angle: number) {
	return {
		x: Math.round((cx + Math.cos(angle) * r) * 100) / 100,
		y: Math.round((cy + Math.sin(angle) * r) * 100) / 100,
	};
}

export function seeded(seed: number) {
	let s = seed;
	return () => {
		s = (s * 16_807) % 2_147_483_647;
		return (s - 1) / 2_147_483_646;
	};
}

export function useUid() {
	return useId().replace(/[^a-zA-Z0-9_-]/gu, "");
}

/** A stand-in avatar: head and shoulders, for the frames. */
export function Sitter({ cx = 60, cy = 60, r = 30 }) {
	return (
		<g>
			<circle cx={cx} cy={cy} fill="#22324a" r={r} />
			<circle cx={cx} cy={cy - r * 0.18} fill="#5d7391" r={r * 0.36} />
			<path
				d={`M${cx - r * 0.62} ${cy + r * 0.78}C${cx - r * 0.55} ${cy + r * 0.2} ${cx + r * 0.55} ${cy + r * 0.2} ${cx + r * 0.62} ${cy + r * 0.78}Z`}
				fill="#5d7391"
			/>
		</g>
	);
}
