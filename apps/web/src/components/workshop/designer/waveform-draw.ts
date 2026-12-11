/**
 * Paints the waveform, the cut window, its fades and the position line
 * onto a canvas. One function, no state: the component calls it whenever
 * something it shows has changed.
 */
import type { Peaks } from "@/lib/audio/peaks";
import { peakColumns } from "@/lib/audio/peaks";
import type { Selection, View } from "@/lib/audio/selection";

export interface WaveformColors {
	/** The cut window's fill and its edges (the player's accent). */
	accent: string;
	/** The waveform inside the window. */
	ink: string;
	/** The waveform outside the window. */
	muted: string;
}

export interface WaveformScene {
	colors: WaveformColors;
	/** Samples faded in at the start and out at the end of the window. */
	fadeIn: number;
	fadeOut: number;
	/** CSS pixel size of the canvas. */
	height: number;
	peaks: Peaks;
	/** Sample the position line sits at, or null. */
	playhead: number | null;
	/** Null draws the plain waveform (the submission page's player). */
	selection: Selection | null;
	view: View;
	width: number;
}

/** Width of an edge handle, in CSS pixels. */
export const HANDLE_WIDTH = 4;

export const sampleToX = (sample: number, view: View, width: number): number =>
	((sample - view.from) / Math.max(1, view.to - view.from)) * width;

export const xToSample = (x: number, view: View, width: number): number =>
	view.from + (x / Math.max(1, width)) * (view.to - view.from);

function drawFade(
	ctx: CanvasRenderingContext2D,
	scene: WaveformScene,
	fromX: number,
	toX: number,
	rising: boolean
): void {
	if (Math.abs(toX - fromX) < 2) {
		return;
	}
	ctx.beginPath();
	ctx.moveTo(fromX, rising ? scene.height : 0);
	ctx.lineTo(toX, rising ? 0 : scene.height);
	ctx.stroke();
}

export function drawWaveform(
	ctx: CanvasRenderingContext2D,
	scene: WaveformScene
): void {
	const { colors, height, peaks, selection, view, width } = scene;
	ctx.clearRect(0, 0, width, height);
	const columns = Math.max(1, Math.floor(width));
	const { max, min } = peakColumns(peaks, view.from, view.to, columns);
	const startX = selection ? sampleToX(selection.start, view, width) : 0;
	const endX = selection
		? sampleToX(selection.start + selection.length, view, width)
		: width;

	if (selection) {
		ctx.globalAlpha = 0.16;
		ctx.fillStyle = colors.accent;
		ctx.fillRect(startX, 0, endX - startX, height);
		ctx.globalAlpha = 1;
	}

	const middle = height / 2;
	const scale = middle - 2;
	for (let x = 0; x < columns; x += 1) {
		const inside = x >= startX && x < endX;
		ctx.fillStyle = inside ? colors.ink : colors.muted;
		ctx.globalAlpha = inside ? 1 : 0.55;
		const top = middle - (max[x] ?? 0) * scale;
		const bottom = middle - (min[x] ?? 0) * scale;
		// At least one pixel, so silence still draws a line.
		ctx.fillRect(x, top, 1, Math.max(1, bottom - top));
	}
	ctx.globalAlpha = 1;

	if (selection) {
		ctx.fillStyle = colors.accent;
		ctx.fillRect(startX - HANDLE_WIDTH / 2, 0, HANDLE_WIDTH, height);
		ctx.fillRect(endX - HANDLE_WIDTH / 2, 0, HANDLE_WIDTH, height);
		// How the volume comes in and goes out.
		ctx.strokeStyle = colors.accent;
		ctx.lineWidth = 2;
		const perSample = width / Math.max(1, view.to - view.from);
		drawFade(ctx, scene, startX, startX + scene.fadeIn * perSample, true);
		drawFade(ctx, scene, endX - scene.fadeOut * perSample, endX, false);
	}

	if (scene.playhead !== null) {
		const x = sampleToX(scene.playhead, view, width);
		if (x >= 0 && x <= width) {
			ctx.fillStyle = colors.ink;
			ctx.fillRect(Math.round(x), 0, 2, height);
		}
	}
}

/** Which part of the window a pointer at `x` grabs. */
export function hitTest(
	x: number,
	selection: Selection,
	view: View,
	width: number
): "end" | "inside" | "outside" | "start" {
	const startX = sampleToX(selection.start, view, width);
	const endX = sampleToX(selection.start + selection.length, view, width);
	// A finger needs more room than a mouse: 12 px either side of an edge.
	const reach = 12;
	if (Math.abs(x - endX) <= reach) {
		return "end";
	}
	if (Math.abs(x - startX) <= reach) {
		return "start";
	}
	return x > startX && x < endX ? "inside" : "outside";
}
