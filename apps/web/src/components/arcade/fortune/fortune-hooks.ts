"use client";

// Small display hooks of the Fort Fortune screen. None of them decides
// anything: they time animations around the server's answers.
import type { CSSProperties } from "react";
import { useEffect, useRef, useState } from "react";

/** CSS custom properties for a `style` prop. */
export const cssVars = (vars: Record<string, string | number>): CSSProperties =>
	vars as CSSProperties;

/**
 * The last rise of a number: how much it gained, and how often it has risen.
 * The count keys a one-shot animation, so it plays once per rise.
 */
export function useGain(value: number): { gain: number; runs: number } {
	const [prev, setPrev] = useState(value);
	const [last, setLast] = useState({ gain: 0, runs: 0 });
	if (value !== prev) {
		setPrev(value);
		if (value > prev) {
			setLast({ gain: value - prev, runs: last.runs + 1 });
		}
	}
	return last;
}

/** Counts the times `value` changed in a way `when` accepts. */
export function useBumps<T>(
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

const REDUCE = "(prefers-reduced-motion: reduce)";

/** True when the player asked the system for less motion. */
export function useReducedMotion(): boolean {
	const [reduced, setReduced] = useState(false);
	useEffect(() => {
		const query = window.matchMedia(REDUCE);
		setReduced(query.matches);
		const onChange = () => setReduced(query.matches);
		query.addEventListener("change", onChange);
		return () => query.removeEventListener("change", onChange);
	}, []);
	return reduced;
}

/** Calls `fn` once after `ms`, unless `key` changes or the part unmounts first. */
export function useAfter(key: unknown, ms: number | null, fn: () => void) {
	const latest = useRef(fn);
	useEffect(() => {
		latest.current = fn;
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` restarts the timer on purpose
	useEffect(() => {
		if (ms === null) {
			return;
		}
		const id = window.setTimeout(() => latest.current(), ms);
		return () => window.clearTimeout(id);
	}, [key, ms]);
}

/** "2 minutes 31 seconds", for a screen reader. */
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

/** "2:31" under an hour, "3h 12m" from an hour on. */
export function clock(seconds: number): string {
	const s = Math.max(0, Math.round(seconds));
	if (s < 3600) {
		return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
	}
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	return m === 0 ? `${h}h` : `${h}h ${m}m`;
}
