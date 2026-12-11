"use client";

import { useEffect, useRef, useState } from "react";
import { clamp, mix } from "./motion";

/*
 * The play and pause mark of the step player, from Bencho's Step Player
 * (https://bencho.dev/blocks/step-player, MIT). The mark is drawn, not
 * swapped: both shapes are the same two quadrilaterals, and the difference
 * is where eight points are. The pause is a pair of bars; the play is that
 * pair with the inner edges pulled to the middle, a triangle split down its
 * own axis. Nothing appears and nothing leaves.
 */

/* In and out: a round trip between two shapes, not an arrival at one. */
const swing = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

const MORPH_MS = 300;

function useTween(to: number, instant: boolean) {
	const [at, setAt] = useState(to);
	const current = useRef(to);

	useEffect(() => {
		if (instant) {
			current.current = to;
			setAt(to);
			return;
		}
		const from = current.current;
		if (from === to) {
			return;
		}
		let frame = 0;
		const t0 = performance.now();
		const step = (now: number) => {
			const t = Math.min(1, (now - t0) / MORPH_MS);
			current.current = from + (to - from) * swing(t);
			setAt(current.current);
			frame = t < 1 ? requestAnimationFrame(step) : 0;
		};
		frame = requestAnimationFrame(step);
		return () => cancelAnimationFrame(frame);
	}, [to, instant]);

	return at;
}

/* Lucide's own points, wound the same way in both shapes. */
const PAUSE_LEFT = [6, 4, 10, 4, 10, 20, 6, 20] as const;
const PLAY_LEFT = [6.5, 4, 13.25, 8, 13.25, 16, 6.5, 20] as const;
const PAUSE_RIGHT = [14, 4, 18, 4, 18, 20, 14, 20] as const;
const PLAY_RIGHT = [13.25, 8, 20, 12, 20, 12, 13.25, 16] as const;

function quad(a: readonly number[], b: readonly number[], t: number) {
	let d = "";
	for (let i = 0; i < 8; i += 2) {
		const x = mix(a[i] ?? 0, b[i] ?? 0, t).toFixed(2);
		const y = mix(a[i + 1] ?? 0, b[i + 1] ?? 0, t).toFixed(2);
		d += `${i === 0 ? "M" : "L"}${x} ${y}`;
	}
	return `${d}Z`;
}

export function PlayMark({
	playing,
	size,
	still,
}: {
	playing: boolean;
	size: number;
	still: boolean;
}) {
	// 0 is the pause, 1 is the play.
	const t = useTween(playing ? 0 : 1, still);
	// Zero at both ends and one in the middle: the mark squashes across as it
	// stretches up, the halves lean into each other, and it tips a few degrees.
	const goo = Math.sin(clamp(t, 0, 1) * Math.PI);
	const pull = 1.6 * goo;
	const tip = (playing ? -9 : 9) * goo;

	return (
		<svg
			aria-hidden="true"
			fill="currentColor"
			height={size}
			stroke="currentColor"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth={2}
			style={{
				transform: `rotate(${tip}deg) scale(${1 - 0.13 * goo}, ${1 + 0.11 * goo})`,
				transformOrigin: "50% 50%",
			}}
			viewBox="0 0 24 24"
			width={size}
		>
			<path
				d={quad(PAUSE_LEFT, PLAY_LEFT, t)}
				transform={`translate(${pull} 0)`}
			/>
			<path
				d={quad(PAUSE_RIGHT, PLAY_RIGHT, t)}
				transform={`translate(${-pull} 0)`}
			/>
		</svg>
	);
}
