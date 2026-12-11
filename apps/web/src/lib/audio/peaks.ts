/**
 * Waveform peaks for the Item Designer. Pure functions over sample arrays:
 * no Web Audio here, so they run in tests and could run in a worker. The
 * page calls the `…Chunked` variants, which hand control back to the browser
 * between blocks so a five minute song does not freeze it.
 */

/** Samples per bucket of the base peaks (about 172 buckets a second at 44.1 kHz). */
export const PEAK_BUCKET = 256;
/** Samples worked on between two yields to the browser. */
export const CHUNK_SAMPLES = 2 ** 20;

export interface Peaks {
	/** Samples summarised by one bucket. */
	bucket: number;
	/** Highest sample of each bucket. */
	max: Float32Array;
	/** Lowest sample of each bucket. */
	min: Float32Array;
}

/** Average of the channels, one sample at a time (`from`..`to` of the output). */
export function mixInto(
	out: Float32Array,
	channels: readonly Float32Array[],
	from = 0,
	to = out.length
): void {
	const count = channels.length;
	if (count === 0) {
		return;
	}
	for (let i = from; i < to; i += 1) {
		let sum = 0;
		for (const channel of channels) {
			sum += channel[i] ?? 0;
		}
		out[i] = sum / count;
	}
}

/** Stereo (or more) to mono. */
export function mixToMono(channels: readonly Float32Array[]): Float32Array {
	const out = new Float32Array(channels[0]?.length ?? 0);
	mixInto(out, channels);
	return out;
}

/** Fill the buckets `fromBucket`..`toBucket` of `peaks` from `samples`. */
export function fillPeaks(
	peaks: Peaks,
	samples: Float32Array,
	fromBucket = 0,
	toBucket = peaks.max.length
): void {
	for (let b = fromBucket; b < toBucket; b += 1) {
		const start = b * peaks.bucket;
		const end = Math.min(samples.length, start + peaks.bucket);
		let lo = 0;
		let hi = 0;
		for (let i = start; i < end; i += 1) {
			const s = samples[i] ?? 0;
			if (s < lo) {
				lo = s;
			} else if (s > hi) {
				hi = s;
			}
		}
		peaks.min[b] = lo;
		peaks.max[b] = hi;
	}
}

export function emptyPeaks(sampleCount: number, bucket = PEAK_BUCKET): Peaks {
	const buckets = Math.ceil(sampleCount / bucket);
	return {
		bucket,
		max: new Float32Array(buckets),
		min: new Float32Array(buckets),
	};
}

/** Min and max of every `bucket` samples. */
export function computePeaks(
	samples: Float32Array,
	bucket = PEAK_BUCKET
): Peaks {
	const peaks = emptyPeaks(samples.length, bucket);
	fillPeaks(peaks, samples);
	return peaks;
}

/**
 * The peaks of the samples `from`..`to` squeezed into `columns` pixel
 * columns: the lowest and highest sample each column covers.
 */
export function peakColumns(
	peaks: Peaks,
	from: number,
	to: number,
	columns: number
): { max: Float32Array; min: Float32Array } {
	const min = new Float32Array(columns);
	const max = new Float32Array(columns);
	const span = Math.max(1, to - from);
	const last = peaks.max.length - 1;
	for (let x = 0; x < columns; x += 1) {
		const first = Math.floor((from + (x / columns) * span) / peaks.bucket);
		// The bucket holding the column's last sample (its end is exclusive).
		const end = Math.max(
			first,
			Math.ceil((from + ((x + 1) / columns) * span) / peaks.bucket) - 1
		);
		let lo = 0;
		let hi = 0;
		for (let b = Math.max(0, first); b <= Math.min(last, end); b += 1) {
			lo = Math.min(lo, peaks.min[b] ?? 0);
			hi = Math.max(hi, peaks.max[b] ?? 0);
		}
		min[x] = lo;
		max[x] = hi;
	}
	return { max, min };
}

/** Largest absolute sample. */
export function peakOf(samples: Float32Array): number {
	let peak = 0;
	for (const s of samples) {
		const a = s < 0 ? -s : s;
		if (a > peak) {
			peak = a;
		}
	}
	return peak;
}

/** A sample this close to full scale counts as clipped. */
const CLIP_LEVEL = 0.999;
/** This many clipped samples in a row is a flat top, not one loud sample. */
const CLIP_RUN = 3;

/** True when the recording has flat tops: it was clipped before it got here. */
export function isClipped(samples: Float32Array): boolean {
	let run = 0;
	for (const s of samples) {
		if (s >= CLIP_LEVEL || s <= -CLIP_LEVEL) {
			run += 1;
			if (run >= CLIP_RUN) {
				return true;
			}
		} else {
			run = 0;
		}
	}
	return false;
}

/** Let the browser paint and handle input before the next block of work. */
export const yieldToBrowser = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Mono mix and base peaks of a decoded file, in blocks of `CHUNK_SAMPLES`
 * with a pause between them. `pause` is replaceable for tests.
 */
export async function analyseChunked(
	channels: readonly Float32Array[],
	pause: () => Promise<void> = yieldToBrowser
): Promise<{ peaks: Peaks; samples: Float32Array }> {
	const length = channels[0]?.length ?? 0;
	const samples = new Float32Array(length);
	const peaks = emptyPeaks(length);
	const bucketsPerChunk = CHUNK_SAMPLES / peaks.bucket;
	for (let from = 0, bucket = 0; from < length; from += CHUNK_SAMPLES) {
		const to = Math.min(length, from + CHUNK_SAMPLES);
		mixInto(samples, channels, from, to);
		const nextBucket = Math.min(peaks.max.length, bucket + bucketsPerChunk);
		fillPeaks(peaks, samples, bucket, nextBucket);
		bucket = nextBucket;
		// biome-ignore lint/performance/noAwaitInLoops: the pause between blocks is the point
		await pause();
	}
	return { peaks, samples };
}
