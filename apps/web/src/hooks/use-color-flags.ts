"use client";

import { useSyncExternalStore } from "react";

/** Minimum channel spread (0 to 255) that counts as colour, not grey text. */
const CHROMA_MIN = 40;

/**
 * Pure check (unit-tested): do these RGBA pixels hold real colour? A colour
 * flag emoji does; the two grey letters a system without flag glyphs draws
 * instead (Windows) do not.
 */
export function hasChroma(pixels: ArrayLike<number>): boolean {
	for (let i = 0; i + 3 < pixels.length; i += 4) {
		const r = pixels[i] ?? 0;
		const g = pixels[i + 1] ?? 0;
		const b = pixels[i + 2] ?? 0;
		const alpha = pixels[i + 3] ?? 0;
		if (alpha > 0 && Math.max(r, g, b) - Math.min(r, g, b) > CHROMA_MIN) {
			return true;
		}
	}
	return false;
}

let supported: boolean | null = null;

/** Draws the Swiss flag (red and white) once and looks for its red. */
function detectColorFlags(): boolean {
	if (supported !== null) {
		return supported;
	}
	supported = false;
	try {
		const canvas = document.createElement("canvas");
		canvas.width = 24;
		canvas.height = 24;
		const context = canvas.getContext("2d", { willReadFrequently: true });
		if (context) {
			context.fillStyle = "#000";
			context.textBaseline = "top";
			context.font = "20px sans-serif";
			context.fillText("\u{1F1E8}\u{1F1ED}", 0, 0);
			supported = hasChroma(context.getImageData(0, 0, 24, 24).data);
		}
	} catch {
		supported = false;
	}
	return supported;
}

const subscribe = () => () => undefined;
const onServer = () => false;

/**
 * Can this device draw flag emoji in colour? False on the server and on
 * Windows, so the first paint and hydration agree; callers then show a
 * country code instead of a flag.
 */
export function useColorFlags(): boolean {
	return useSyncExternalStore(subscribe, detectColorFlags, onServer);
}
