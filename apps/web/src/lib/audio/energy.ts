/**
 * Auto cut: find the part of a song to keep. The best window is the loudest
 * sustained one (highest RMS energy over the window's length). Its start is
 * then moved, within a small range and without giving up loudness, to where
 * the sound rises (a beat, the start of a phrase), so the cut does not begin
 * in the middle of a note. Pure functions.
 */

/** Length of one step of the energy envelope. */
export const HOP_MS = 10;
/** How far the start may move to land on a rising edge. */
const SNAP_RANGE_MS = 350;
/** A snapped window keeps at least this share of the best window's energy. */
const SNAP_KEEP = 0.97;
/** Steps averaged on each side of a candidate edge. */
const EDGE_STEPS = 4;
/** A window replaces the best so far only when it is louder by more than rounding. */
const LOUDER = 1 + 1e-9;

export interface Envelope {
	/** Mean square of every hop. */
	energy: Float32Array;
	/** Samples per hop. */
	hop: number;
	/** `sums[i]` is the energy of hops `0..i-1`: any window is one subtraction. */
	sums: Float64Array;
}

/** Mean square energy of every `HOP_MS` of `samples`, from hop `from` to `to`. */
export function fillEnvelope(
	envelope: Envelope,
	samples: Float32Array,
	from = 0,
	to = envelope.energy.length
): void {
	const { energy, hop, sums } = envelope;
	for (let h = from; h < to; h += 1) {
		const start = h * hop;
		const end = Math.min(samples.length, start + hop);
		let sum = 0;
		for (let i = start; i < end; i += 1) {
			const s = samples[i] ?? 0;
			sum += s * s;
		}
		const value = end > start ? sum / (end - start) : 0;
		energy[h] = value;
		sums[h + 1] = (sums[h] ?? 0) + value;
	}
}

export function emptyEnvelope(
	sampleCount: number,
	sampleRate: number
): Envelope {
	const hop = Math.max(1, Math.round((sampleRate * HOP_MS) / 1000));
	const hops = Math.ceil(sampleCount / hop);
	return {
		energy: new Float32Array(hops),
		hop,
		sums: new Float64Array(hops + 1),
	};
}

export function computeEnvelope(
	samples: Float32Array,
	sampleRate: number
): Envelope {
	const envelope = emptyEnvelope(samples.length, sampleRate);
	fillEnvelope(envelope, samples);
	return envelope;
}

/** Summed energy of `hops` hops starting at hop `start`. */
export function windowEnergy(
	envelope: Envelope,
	start: number,
	hops: number
): number {
	const last = envelope.sums.length - 1;
	const from = Math.max(0, Math.min(last, start));
	const to = Math.max(from, Math.min(last, start + hops));
	return (envelope.sums[to] ?? 0) - (envelope.sums[from] ?? 0);
}

/** RMS level of the samples `from`..`to`, 0 to 1. */
export function rms(
	samples: Float32Array,
	from = 0,
	to = samples.length
): number {
	let sum = 0;
	const end = Math.min(samples.length, to);
	for (let i = Math.max(0, from); i < end; i += 1) {
		const s = samples[i] ?? 0;
		sum += s * s;
	}
	return end > from ? Math.sqrt(sum / (end - from)) : 0;
}

/** How much louder the steps from `hop` on are than the steps before it. */
function rise(envelope: Envelope, hop: number): number {
	// The first steps have no full stretch before them: the source starting
	// is not a rise in the sound.
	if (hop < EDGE_STEPS) {
		return 0;
	}
	const after = windowEnergy(envelope, hop, EDGE_STEPS);
	const before = windowEnergy(envelope, hop - EDGE_STEPS, EDGE_STEPS);
	return after - before;
}

export interface WindowPick {
	/** The start was moved onto a rising edge. */
	onEdge: boolean;
	/** First sample of the window. */
	start: number;
}

/**
 * The window of `windowSamples` to keep: the loudest one, starting on a
 * rising edge when there is one close by. A source shorter than the window
 * is kept whole (start 0).
 */
export function pickWindow(
	envelope: Envelope,
	sampleCount: number,
	windowSamples: number
): WindowPick {
	const { hop } = envelope;
	const hops = Math.max(1, Math.round(windowSamples / hop));
	const lastStart = Math.floor(Math.max(0, sampleCount - windowSamples) / hop);
	if (lastStart === 0) {
		return { onEdge: false, start: 0 };
	}
	let best = 0;
	let bestEnergy = -1;
	for (let h = 0; h <= lastStart; h += 1) {
		const e = windowEnergy(envelope, h, hops);
		// Clearly louder only: rounding noise must not move an even signal.
		if (e > bestEnergy * LOUDER) {
			bestEnergy = e;
			best = h;
		}
	}
	// The starts around the best one that are (almost) as loud: when the loud
	// part is longer than the window, that is a whole stretch of them.
	const keep = bestEnergy * SNAP_KEEP;
	const reach = Math.max(Math.round(SNAP_RANGE_MS / HOP_MS), hops);
	let from = best;
	while (
		from > 0 &&
		best - from < reach &&
		windowEnergy(envelope, from - 1, hops) >= keep
	) {
		from -= 1;
	}
	let to = best;
	while (
		to < lastStart &&
		to - best < reach &&
		windowEnergy(envelope, to + 1, hops) >= keep
	) {
		to += 1;
	}
	// Of those, take the one where the sound rises the most.
	let edge = best;
	let edgeRise = 0;
	for (let h = from; h <= to; h += 1) {
		const r = rise(envelope, h);
		if (r > edgeRise) {
			edgeRise = r;
			edge = h;
		}
	}
	// A rise only counts when it stands out against the window's own level.
	const typical = bestEnergy / hops;
	const onEdge = edgeRise > typical * EDGE_STEPS * 0.25;
	const startHop = onEdge ? edge : best;
	return {
		onEdge,
		start: Math.min(startHop * hop, Math.max(0, sampleCount - windowSamples)),
	};
}
