/**
 * From a selection to the file the game team gets: cut, fades, resample to
 * a rate TF2 plays, even volume, 16 bit mono WAV. Runs in the browser; the
 * steps themselves are the pure functions of `process.ts`.
 */
import { encodeWavPcm16 } from "@hype/contracts/wav";
import { outputSampleRate } from "@hype/contracts/workshop-designer";
import type { CutSettings } from "./process";
import {
	cutSelection,
	normalizePeak,
	resampledLength,
	resampleLinear,
} from "./process";

type OfflineContext = typeof OfflineAudioContext;

const offlineContext = (): OfflineContext | undefined => {
	const scope = globalThis as unknown as {
		OfflineAudioContext?: OfflineContext;
		webkitOfflineAudioContext?: OfflineContext;
	};
	return scope.OfflineAudioContext ?? scope.webkitOfflineAudioContext;
};

/**
 * Resample with the browser's own resampler (an OfflineAudioContext at the
 * target rate). Falls back to the linear resampler when the browser has
 * none or refuses the rate.
 */
export async function resample(
	samples: Float32Array,
	fromRate: number,
	toRate: number
): Promise<Float32Array> {
	if (fromRate === toRate) {
		return samples;
	}
	const Offline = offlineContext();
	const length = resampledLength(samples.length, fromRate, toRate);
	if (!Offline || length === 0) {
		return resampleLinear(samples, fromRate, toRate);
	}
	try {
		const context = new Offline(1, length, toRate);
		const buffer = context.createBuffer(1, samples.length, fromRate);
		buffer.getChannelData(0).set(samples);
		const node = context.createBufferSource();
		node.buffer = buffer;
		node.connect(context.destination);
		node.start();
		const rendered = await context.startRendering();
		return rendered.getChannelData(0).slice(0, length);
	} catch {
		return resampleLinear(samples, fromRate, toRate);
	}
}

export interface RenderedCut {
	durationMs: number;
	sampleRate: number;
	/** The cut as it will sound, at `sampleRate`. */
	samples: Float32Array;
	/** The WAV file. */
	wav: Uint8Array<ArrayBuffer>;
}

/** What the file will be, known before it is rendered. */
export function cutFacts(lengthSamples: number, sourceRate: number) {
	const seconds = lengthSamples / sourceRate;
	const sampleRate = outputSampleRate(seconds);
	const samples = resampledLength(lengthSamples, sourceRate, sampleRate);
	return { bytes: 44 + samples * 2, sampleRate, seconds };
}

/** Render the selection to the designer's WAV. */
export async function renderCut(
	source: Float32Array,
	sourceRate: number,
	settings: CutSettings,
	evenVolume: boolean
): Promise<RenderedCut> {
	const cut = cutSelection(source, sourceRate, settings);
	const sampleRate = outputSampleRate(cut.length / sourceRate);
	const samples = await resample(cut, sourceRate, sampleRate);
	if (evenVolume) {
		normalizePeak(samples);
	}
	return {
		durationMs: Math.round((samples.length / sampleRate) * 1000),
		sampleRate,
		samples,
		wav: encodeWavPcm16(samples, sampleRate),
	};
}
