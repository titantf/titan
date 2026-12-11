"use client";

import type { CSSProperties } from "react";
import { useEffect, useState } from "react";

/** CSS custom properties for a `style` prop. */
export const cssVars = (vars: Record<string, string | number>): CSSProperties =>
	vars as CSSProperties;

/**
 * Counts the times `value` changed in a way `when` accepts. The count keys a
 * one-shot CSS animation, so it plays once per change and to its end, however
 * fast the page answers.
 */
export function useBumps<T extends string | number | boolean | null>(
	value: T,
	when: (prev: T, next: T) => boolean
): number {
	const [prev, setPrev] = useState(value);
	const [count, setCount] = useState(0);
	if (value !== prev) {
		setPrev(value);
		if (when(prev, value)) {
			setCount(count + 1);
		}
	}
	return count;
}

/**
 * The last rise of a number: how much it gained, and how often it has risen.
 * A number that arrives (from null) has not risen.
 */
export function useGain(value: number | null): { gain: number; runs: number } {
	const [prev, setPrev] = useState(value);
	const [last, setLast] = useState({ gain: 0, runs: 0 });
	if (value !== prev) {
		setPrev(value);
		if (prev !== null && value !== null && value > prev) {
			setLast({ gain: value - prev, runs: last.runs + 1 });
		}
	}
	return last;
}

export interface CropFx {
	/** `pop`: a new sprite came out of the earth. `drink`: it was watered. */
	kind: "pop" | "drink" | null;
	runs: number;
}

/** Which one-shot effect the crop plays: a new sprite wins over a watering. */
export function useCropFx(sprite: string, progress: number): CropFx {
	const [seen, setSeen] = useState({ progress, sprite });
	const [fx, setFx] = useState<CropFx>({ kind: null, runs: 0 });
	if (seen.sprite !== sprite || seen.progress !== progress) {
		setSeen({ progress, sprite });
		if (seen.sprite !== sprite) {
			setFx({ kind: sprite ? "pop" : null, runs: fx.runs + 1 });
		} else if (progress > seen.progress) {
			setFx({ kind: "drink", runs: fx.runs + 1 });
		}
	}
	return fx;
}

/** The harvest burst remembers which crop it was after the plot is empty. */
export function useBurst(
	harvesting: boolean,
	cropId: string | null
): { cropId: string; runs: number } | null {
	const [was, setWas] = useState(harvesting);
	const [burst, setBurst] = useState<{ cropId: string; runs: number } | null>(
		null
	);
	if (harvesting !== was) {
		setWas(harvesting);
		if (harvesting && cropId) {
			setBurst({ cropId, runs: (burst?.runs ?? 0) + 1 });
		}
	}
	return burst;
}

/**
 * Counts a number of seconds down on its own between two updates from the
 * page, and starts again from every new value. Stops at zero.
 */
export function useCountdown(seconds: number | null): number | null {
	const [from, setFrom] = useState(seconds);
	const [left, setLeft] = useState(seconds);
	if (seconds !== from) {
		setFrom(seconds);
		setLeft(seconds);
	}
	const ticking = left !== null && left > 0;
	useEffect(() => {
		if (!ticking) {
			return;
		}
		const id = setInterval(
			() => setLeft((s) => (s === null ? s : Math.max(0, s - 1))),
			1000
		);
		return () => clearInterval(id);
	}, [ticking]);
	return left;
}

/** "2:31" under an hour, "3h 12m" from an hour on. */
export function formatClock(seconds: number): string {
	const s = Math.max(0, Math.round(seconds));
	if (s < 3600) {
		return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
	}
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** A far-off time, without ticking seconds: "51m", "3h 12m". */
export function formatSpan(seconds: number): string {
	const s = Math.max(0, Math.round(seconds));
	if (s < 600) {
		return formatClock(s);
	}
	if (s < 3600) {
		return `${Math.ceil(s / 60)}m`;
	}
	return formatClock(s);
}

/** The same time for a screen reader: "2 minutes 31 seconds". */
export function spokenClock(seconds: number): string {
	const s = Math.max(0, Math.round(seconds));
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const parts = [
		h ? `${h} hour${h === 1 ? "" : "s"}` : "",
		m ? `${m} minute${m === 1 ? "" : "s"}` : "",
		h ? "" : `${s % 60} second${s % 60 === 1 ? "" : "s"}`,
	];
	return parts.filter(Boolean).join(" ");
}
