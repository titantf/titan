/**
 * What happens to a cut between the selection and the WAV file: fades, the
 * loop crossfade, even volume (peak normalising) and resampling. Pure
 * functions over Float32Array; `resample.ts` holds the browser's resampler.
 */
import { peakOf } from "./peaks";

/** "Even volume" brings the loudest sample to this level. */
export const NORMALIZE_DBFS = -1;

export const dbToGain = (db: number): number => 10 ** (db / 20);

const msToSamples = (ms: number, sampleRate: number): number =>
	Math.max(0, Math.round((ms / 1000) * sampleRate));

/** Raised cosine from 0 to 1: no click at either end of a fade. */
const ramp = (t: number): number => 0.5 - 0.5 * Math.cos(Math.PI * t);

/**
 * Fade the first `fadeInMs` in and the last `fadeOutMs` out, in place. The
 * two fades never overlap: each is cut to at most half of the clip.
 */
export function applyFades(
	samples: Float32Array,
	sampleRate: number,
	fadeInMs: number,
	fadeOutMs: number
): Float32Array {
	const half = Math.floor(samples.length / 2);
	const fadeIn = Math.min(half, msToSamples(fadeInMs, sampleRate));
	const fadeOut = Math.min(half, msToSamples(fadeOutMs, sampleRate));
	for (let i = 0; i < fadeIn; i += 1) {
		samples[i] = (samples[i] ?? 0) * ramp(i / fadeIn);
	}
	for (let i = 0; i < fadeOut; i += 1) {
		const at = samples.length - 1 - i;
		samples[at] = (samples[at] ?? 0) * ramp(i / fadeOut);
	}
	return samples;
}

/**
 * Scale `samples` in place so the loudest one sits at `targetDb` dBFS.
 * Silence is left alone. Returns the gain that was applied.
 */
export function normalizePeak(
	samples: Float32Array,
	targetDb = NORMALIZE_DBFS
): number {
	const peak = peakOf(samples);
	if (peak === 0) {
		return 1;
	}
	const gain = dbToGain(targetDb) / peak;
	for (let i = 0; i < samples.length; i += 1) {
		samples[i] = (samples[i] ?? 0) * gain;
	}
	return gain;
}

/** A copy of the samples `start`..`start + length` of `source` (zero padded). */
export function sliceWindow(
	source: Float32Array,
	start: number,
	length: number
): Float32Array {
	const out = new Float32Array(Math.max(0, length));
	const from = Math.max(0, start);
	out.set(source.subarray(from, Math.min(source.length, start + length)));
	return out;
}

/**
 * A loop of `length` samples from `start` whose end runs into its own
 * beginning: over the last `fadeMs`, the clip fades out while the sound
 * just before `start` fades in. When the game starts the clip again, the
 * music continues from where that lead-in ended, without a jump. With no
 * sound before `start` there is nothing to blend and the loop is cut plain.
 */
export function loopCrossfade(
	source: Float32Array,
	sampleRate: number,
	start: number,
	length: number,
	fadeMs: number
): Float32Array {
	const out = sliceWindow(source, start, length);
	const fade = Math.min(
		msToSamples(fadeMs, sampleRate),
		Math.max(0, start),
		Math.floor(out.length / 2)
	);
	for (let i = 0; i < fade; i += 1) {
		const t = ramp((i + 1) / (fade + 1));
		const at = out.length - fade + i;
		const leadIn = source[start - fade + i] ?? 0;
		out[at] = (out[at] ?? 0) * (1 - t) + leadIn * t;
	}
	return out;
}

/** Length of `length` samples after resampling `fromRate` → `toRate`. */
export const resampledLength = (
	length: number,
	fromRate: number,
	toRate: number
): number => Math.max(0, Math.round((length * toRate) / fromRate));

/**
 * Linear resampler: what the page falls back to where an
 * OfflineAudioContext is not available. Going down in rate it first averages
 * the samples each output sample replaces, which keeps most aliasing out.
 */
export function resampleLinear(
	samples: Float32Array,
	fromRate: number,
	toRate: number
): Float32Array {
	if (fromRate === toRate) {
		return samples.slice();
	}
	const out = new Float32Array(
		resampledLength(samples.length, fromRate, toRate)
	);
	const step = fromRate / toRate;
	const last = samples.length - 1;
	for (let i = 0; i < out.length; i += 1) {
		const at = i * step;
		if (step > 1) {
			const from = Math.floor(at);
			const to = Math.min(
				samples.length,
				Math.max(from + 1, Math.floor(at + step))
			);
			let sum = 0;
			for (let j = from; j < to; j += 1) {
				sum += samples[j] ?? 0;
			}
			out[i] = sum / (to - from);
			continue;
		}
		const left = Math.min(last, Math.floor(at));
		const right = Math.min(last, left + 1);
		const mix = at - left;
		out[i] = (samples[left] ?? 0) * (1 - mix) + (samples[right] ?? 0) * mix;
	}
	return out;
}

export interface CutSettings {
	/** Loop kinds: blend the end into the lead-in instead of fading. */
	crossfadeMs: number;
	fadeInMs: number;
	fadeOutMs: number;
	/** Samples of the source to keep. */
	length: number;
	/** The game restarts the clip (Dispenser Theme). */
	loop: boolean;
	/** First sample of the source to keep. */
	start: number;
}

/**
 * The selection with its fades (or loop crossfade), at the source's sample
 * rate. Resampling, "even volume" and the WAV header come after.
 */
export function cutSelection(
	source: Float32Array,
	sampleRate: number,
	settings: CutSettings
): Float32Array {
	if (settings.loop) {
		return loopCrossfade(
			source,
			sampleRate,
			settings.start,
			settings.length,
			settings.crossfadeMs
		);
	}
	return applyFades(
		sliceWindow(source, settings.start, settings.length),
		sampleRate,
		settings.fadeInMs,
		settings.fadeOutMs
	);
}
