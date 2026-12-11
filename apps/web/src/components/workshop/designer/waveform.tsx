"use client";

import { cn } from "@hype/ui/lib/utils";
import { useTheme } from "next-themes";
import type { KeyboardEvent, PointerEvent } from "react";
import { useEffect, useRef, useState } from "react";

import { prefersReducedMotion } from "@/lib/a11y";
import type { Peaks } from "@/lib/audio/peaks";
import type { Selection, SelectionLimits, View } from "@/lib/audio/selection";
import {
	clampSelection,
	formatClock,
	moveSelection,
	nudgeSamples,
	resizeSelection,
} from "@/lib/audio/selection";
import type { WaveformColors } from "./waveform-draw";
import { drawWaveform, hitTest, xToSample } from "./waveform-draw";

/** The cut window on the waveform: what the player can move and resize. */
export interface WaveformCut {
	/** Samples faded at each end of the window (drawn as ramps). */
	fadeIn: number;
	fadeOut: number;
	limits: SelectionLimits;
	onChange: (selection: Selection) => void;
	selection: Selection;
}

const cssColor = (style: CSSStyleDeclaration, name: string, fallback: string) =>
	style.getPropertyValue(name).trim() || fallback;

function readColors(element: Element): WaveformColors {
	const style = getComputedStyle(element);
	return {
		accent: cssColor(style, "--brand", "#4bdeff"),
		ink: cssColor(style, "--foreground", "#888888"),
		muted: cssColor(style, "--muted-foreground", "#888888"),
	};
}

/** Position line refresh under reduced motion: steps, not a sweep. */
const REDUCED_MOTION_STEP_MS = 250;

/**
 * The waveform of a sound. With `cut`, the cut window can be dragged, its
 * edges resized, and moved with the arrow keys (50 ms, with shift 500 ms):
 * it is exposed to assistive tech as a slider of the window's start.
 */
export function Waveform({
	className,
	cut,
	getPlayhead,
	height = 132,
	label,
	onTogglePlay,
	peaks,
	playing = false,
	sampleRate,
	view,
}: {
	className?: string;
	cut?: WaveformCut;
	/** Sample the sound is at right now; read while `playing`. */
	getPlayhead?: () => number | null;
	height?: number;
	label: string;
	/** Space on the focused waveform. */
	onTogglePlay?: () => void;
	peaks: Peaks;
	playing?: boolean;
	sampleRate: number;
	view: View;
}) {
	const wrapper = useRef<HTMLDivElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	const [width, setWidth] = useState(0);
	const { resolvedTheme } = useTheme();
	const drag = useRef<{ grab: number; mode: "end" | "move" | "start" } | null>(
		null
	);
	const selection = cut?.selection ?? null;

	useEffect(() => {
		const element = wrapper.current;
		if (!element) {
			return;
		}
		const observer = new ResizeObserver(() => setWidth(element.clientWidth));
		observer.observe(element);
		setWidth(element.clientWidth);
		return () => observer.disconnect();
	}, []);

	// Paint, and keep painting the position line while the sound plays.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the theme changes the CSS colours read below
	useEffect(() => {
		const element = canvas.current;
		const ctx = element?.getContext("2d");
		if (!(element && ctx) || width === 0) {
			return;
		}
		const ratio = window.devicePixelRatio || 1;
		element.width = Math.round(width * ratio);
		element.height = Math.round(height * ratio);
		ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
		const colors = readColors(element);
		const paint = () =>
			drawWaveform(ctx, {
				colors,
				fadeIn: cut?.fadeIn ?? 0,
				fadeOut: cut?.fadeOut ?? 0,
				height,
				peaks,
				playhead: playing ? (getPlayhead?.() ?? null) : null,
				selection,
				view,
				width,
			});
		paint();
		if (!playing) {
			return;
		}
		if (prefersReducedMotion()) {
			const timer = setInterval(paint, REDUCED_MOTION_STEP_MS);
			return () => clearInterval(timer);
		}
		let frame = requestAnimationFrame(function tick() {
			paint();
			frame = requestAnimationFrame(tick);
		});
		return () => cancelAnimationFrame(frame);
	}, [
		cut?.fadeIn,
		cut?.fadeOut,
		getPlayhead,
		height,
		peaks,
		playing,
		resolvedTheme,
		selection,
		view,
		width,
	]);

	const sampleAt = (event: PointerEvent<HTMLElement>): number => {
		const rect = event.currentTarget.getBoundingClientRect();
		return xToSample(event.clientX - rect.left, view, rect.width);
	};

	const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
		if (!cut) {
			return;
		}
		const rect = event.currentTarget.getBoundingClientRect();
		const sample = sampleAt(event);
		const hit = hitTest(
			event.clientX - rect.left,
			cut.selection,
			view,
			rect.width
		);
		event.currentTarget.setPointerCapture(event.pointerId);
		if (hit === "start" || hit === "end") {
			drag.current = { grab: 0, mode: hit };
			return;
		}
		if (hit === "inside") {
			drag.current = { grab: sample - cut.selection.start, mode: "move" };
			return;
		}
		// A press outside the window brings the window there.
		const moved = clampSelection(
			{
				length: cut.selection.length,
				start: sample - cut.selection.length / 2,
			},
			cut.limits
		);
		drag.current = { grab: sample - moved.start, mode: "move" };
		cut.onChange(moved);
	};

	const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
		const active = drag.current;
		if (!(cut && active)) {
			return;
		}
		const sample = sampleAt(event);
		cut.onChange(
			active.mode === "move"
				? clampSelection(
						{ length: cut.selection.length, start: sample - active.grab },
						cut.limits
					)
				: resizeSelection(cut.selection, active.mode, sample, cut.limits)
		);
	};

	const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
		drag.current = null;
		if (event.currentTarget.hasPointerCapture(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
	};

	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.key === " " && onTogglePlay) {
			event.preventDefault();
			onTogglePlay();
			return;
		}
		if (!cut) {
			return;
		}
		const step = nudgeSamples(sampleRate, event.shiftKey);
		const moves: Record<string, number> = {
			ArrowDown: -step,
			ArrowLeft: -step,
			ArrowRight: step,
			ArrowUp: step,
			End: cut.limits.total,
			Home: -cut.limits.total,
		};
		const delta = moves[event.key];
		if (delta === undefined) {
			return;
		}
		event.preventDefault();
		cut.onChange(moveSelection(cut.selection, delta, cut.limits));
	};

	const seconds = (samples: number) => samples / sampleRate;
	const slider = cut
		? {
				"aria-valuemax": Number(
					seconds(cut.limits.total - cut.selection.length).toFixed(2)
				),
				"aria-valuemin": 0,
				"aria-valuenow": Number(seconds(cut.selection.start).toFixed(2)),
				"aria-valuetext": `Starts at ${formatClock(seconds(cut.selection.start))}, ${seconds(cut.selection.length).toFixed(1)} seconds long`,
				onKeyDown,
				onPointerCancel: onPointerUp,
				onPointerDown,
				onPointerMove,
				onPointerUp,
				role: "slider",
				tabIndex: 0,
			}
		: { role: "img" };
	// Both roles take a name; it goes with the role it names.
	const named = { "aria-label": label, ...slider };

	return (
		<div
			className={cn(
				"relative w-full select-none rounded-xl bg-tint outline-none focus-visible:ring-3 focus-visible:ring-ring",
				cut && "cursor-grab touch-pan-y active:cursor-grabbing",
				className
			)}
			ref={wrapper}
			style={{ height }}
			{...named}
		>
			<canvas aria-hidden className="block size-full rounded-xl" ref={canvas} />
		</div>
	);
}
