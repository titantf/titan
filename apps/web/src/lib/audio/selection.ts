/**
 * The cut window and the visible part of the waveform, in samples of the
 * source. Pure functions: the waveform component only turns pointer and
 * key events into calls of these.
 */

export interface Selection {
	length: number;
	start: number;
}

export interface SelectionLimits {
	/** Longest window: the kind's maximum. */
	max: number;
	/** Shortest window. */
	min: number;
	/** Samples in the source. */
	total: number;
}

const clamp = (value: number, lo: number, hi: number): number =>
	Math.min(Math.max(value, lo), Math.max(lo, hi));

/** The selection brought inside the source and the kind's limits. */
export function clampSelection(
	selection: Selection,
	limits: SelectionLimits
): Selection {
	const longest = Math.min(limits.max, limits.total);
	const length = Math.round(
		clamp(selection.length, Math.min(limits.min, longest), longest)
	);
	const start = Math.round(clamp(selection.start, 0, limits.total - length));
	return { length, start };
}

/** Slide the window by `delta` samples, keeping its length. */
export const moveSelection = (
	selection: Selection,
	delta: number,
	limits: SelectionLimits
): Selection =>
	clampSelection(
		{ length: selection.length, start: selection.start + delta },
		limits
	);

/** Arrow keys: 50 ms, with shift 500 ms. */
export const NUDGE_MS = 50;
export const NUDGE_BIG_MS = 500;

export const nudgeSamples = (sampleRate: number, big: boolean): number =>
	Math.round(((big ? NUDGE_BIG_MS : NUDGE_MS) / 1000) * sampleRate);

/**
 * Drag one edge to `sample`. The other edge stays where it is; the window
 * stops growing at the kind's maximum and stops shrinking at the minimum.
 */
export function resizeSelection(
	selection: Selection,
	edge: "end" | "start",
	sample: number,
	limits: SelectionLimits
): Selection {
	const longest = Math.min(limits.max, limits.total);
	const shortest = Math.min(limits.min, longest);
	const end = selection.start + selection.length;
	if (edge === "end") {
		const next = clamp(sample, selection.start + shortest, limits.total);
		return {
			length: Math.round(Math.min(longest, next - selection.start)),
			start: selection.start,
		};
	}
	const start = clamp(sample, Math.max(0, end - longest), end - shortest);
	return { length: Math.round(end - start), start: Math.round(start) };
}

/** Change the length, keeping the start (the length slider). */
export const setSelectionLength = (
	selection: Selection,
	length: number,
	limits: SelectionLimits
): Selection => clampSelection({ length, start: selection.start }, limits);

/* ---------------------------------- view ---------------------------------- */

/** The samples the waveform shows: `from` up to `to`. */
export interface View {
	from: number;
	to: number;
}

/** Zoom by `factor` (> 1 zooms in) around `center`, never closer than `minSpan`. */
export function zoomView(
	view: View,
	factor: number,
	center: number,
	total: number,
	minSpan: number
): View {
	const span = clamp(
		(view.to - view.from) / factor,
		Math.min(minSpan, total),
		total
	);
	const ratio = (center - view.from) / Math.max(1, view.to - view.from);
	const from = clamp(center - span * ratio, 0, total - span);
	return { from: Math.round(from), to: Math.round(from + span) };
}

/** Move the view so that it starts at `from`. */
export function panView(view: View, from: number, total: number): View {
	const span = view.to - view.from;
	const start = clamp(from, 0, total - span);
	return { from: Math.round(start), to: Math.round(start + span) };
}

/** The view moved, as little as needed, so the whole selection shows. */
export function revealSelection(
	view: View,
	selection: Selection,
	total: number
): View {
	const span = view.to - view.from;
	const end = selection.start + selection.length;
	if (selection.length >= span) {
		// The window is wider than the view: zoom out to it, with a margin.
		const margin = Math.round(selection.length * 0.1);
		const from = clamp(selection.start - margin, 0, total);
		return { from, to: Math.min(total, end + margin) };
	}
	if (selection.start < view.from) {
		return panView(view, selection.start, total);
	}
	if (end > view.to) {
		return panView(view, end - span, total);
	}
	return view;
}

/** `1:23.4` for a position in seconds. */
export function formatClock(seconds: number): string {
	// Whole tenths first, so 59.96 reads 1:00.0 and not 0:60.0.
	const tenths = Math.round(Math.max(0, seconds) * 10);
	const minutes = Math.floor(tenths / 600);
	const rest = (tenths - minutes * 600) / 10;
	return `${minutes}:${rest.toFixed(1).padStart(4, "0")}`;
}
