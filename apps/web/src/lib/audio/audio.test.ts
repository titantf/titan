/// <reference types="bun" />

/**
 * The Item Designer's audio maths on synthetic signals where the right
 * answer is known: peaks, window energy, the auto pick, fades, the loop
 * crossfade, even volume and resampling. (The WAV header is pinned byte for
 * byte in packages/contracts/src/wav.test.ts; the cut window is in
 * ./selection.test.ts.)
 */
import { describe, expect, test } from "bun:test";

import { encodeWavPcm16 } from "@hype/contracts/wav";

import {
	computeEnvelope,
	HOP_MS,
	pickWindow,
	rms,
	windowEnergy,
} from "./energy";
import {
	analyseChunked,
	CHUNK_SAMPLES,
	computePeaks,
	isClipped,
	mixToMono,
	peakColumns,
	peakOf,
} from "./peaks";
import {
	applyFades,
	cutSelection,
	dbToGain,
	loopCrossfade,
	normalizePeak,
	resampledLength,
	resampleLinear,
} from "./process";
import { cutFacts, renderCut } from "./render";
import { readDesignerWav } from "./wav-read";

const RATE = 8000;

/**
 * A sine of `seconds` at `amplitude`. 200 Hz at 8 kHz is two whole periods
 * per 10 ms step, so every step's energy is exactly amplitude² / 2.
 */
function sine(seconds: number, amplitude: number, hz = 200, rate = RATE) {
	const out = new Float32Array(Math.round(seconds * rate));
	for (let i = 0; i < out.length; i += 1) {
		out[i] = Math.sin((2 * Math.PI * hz * i) / rate) * amplitude;
	}
	return out;
}

/** Parts played one after the other. */
function join(...parts: Float32Array[]) {
	const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}

describe("peaks", () => {
	test("min and max of every bucket", () => {
		const samples = Float32Array.from([0.1, -0.5, 0.9, 0.2, -0.3, 0.4, 0.7]);
		const peaks = computePeaks(samples, 3);
		expect([...peaks.max].map((v) => Math.round(v * 10))).toEqual([9, 4, 7]);
		expect([...peaks.min].map((v) => Math.round(v * 10))).toEqual([-5, -3, 0]);
		expect(peakOf(samples)).toBeCloseTo(0.9);
	});

	test("columns of a zoomed view cover exactly their samples", () => {
		const samples = join(sine(1, 0.2), sine(1, 0.8), sine(1, 0.2));
		const peaks = computePeaks(samples, 100);
		const whole = peakColumns(peaks, 0, samples.length, 3);
		expect(whole.max[0]).toBeLessThan(0.25);
		expect(whole.max[1]).toBeGreaterThan(0.75);
		expect(whole.min[1]).toBeLessThan(-0.75);
		expect(whole.max[2]).toBeLessThan(0.25);
		// Zoomed into the loud second only.
		const loud = peakColumns(peaks, RATE + 200, 2 * RATE - 200, 50);
		expect(Math.min(...loud.max)).toBeGreaterThan(0.7);
	});

	test("stereo mixes to mono; clipping is flat tops, not one loud sample", () => {
		const left = Float32Array.from([1, 0.5, -1]);
		const right = Float32Array.from([0, 0.5, 1]);
		expect([...mixToMono([left, right])]).toEqual([0.5, 0.5, 0]);
		expect(isClipped(Float32Array.from([0, 1, 0, -1, 0]))).toBe(false);
		expect(isClipped(Float32Array.from([0, 1, 1, 1, 0]))).toBe(true);
		expect(isClipped(sine(1, 0.9))).toBe(false);
	});

	test("the chunked analysis gives the same result and yields between blocks", async () => {
		const length = CHUNK_SAMPLES * 2 + 1234;
		const left = new Float32Array(length);
		const right = new Float32Array(length);
		for (let i = 0; i < length; i += 997) {
			left[i] = 0.5;
			right[i] = -0.25;
		}
		let pauses = 0;
		const result = await analyseChunked([left, right], () => {
			pauses += 1;
			return Promise.resolve();
		});
		expect(pauses).toBe(3);
		const mono = mixToMono([left, right]);
		expect(result.samples).toEqual(mono);
		expect(result.peaks.max).toEqual(computePeaks(mono).max);
		expect(result.peaks.min).toEqual(computePeaks(mono).min);
	});
});

describe("window energy and the auto pick", () => {
	// 4 s quiet, 2 s loud, 4 s quiet.
	const song = join(sine(4, 0.05), sine(2, 0.8), sine(4, 0.05));
	const envelope = computeEnvelope(song, RATE);

	test("the envelope is the mean square per 10 ms; windows are sums of it", () => {
		expect(envelope.hop).toBe((RATE * HOP_MS) / 1000);
		expect(envelope.energy.length).toBe(1000);
		// A sine's mean square is half its amplitude squared.
		expect(envelope.energy[500]).toBeCloseTo(0.32, 2);
		expect(envelope.energy[100]).toBeCloseTo(0.001_25, 4);
		expect(windowEnergy(envelope, 400, 200)).toBeCloseTo(0.32 * 200, 0);
		expect(windowEnergy(envelope, 0, 200)).toBeLessThan(0.5);
		// Past either end counts as silence.
		expect(windowEnergy(envelope, 990, 500)).toBeCloseTo(
			windowEnergy(envelope, 990, 10)
		);
		expect(rms(song, 4 * RATE, 6 * RATE)).toBeCloseTo(0.8 / Math.SQRT2, 2);
	});

	test("picks the loud part, starting where it starts", () => {
		const pick = pickWindow(envelope, song.length, 2 * RATE);
		expect(pick.onEdge).toBe(true);
		expect(pick.start).toBe(4 * RATE);
	});

	test("a shorter window still starts on the rise, not mid-note", () => {
		const pick = pickWindow(envelope, song.length, RATE);
		expect(pick.start).toBe(4 * RATE);
	});

	test("the loudest of several loud parts wins", () => {
		const two = join(
			sine(2, 0.05),
			sine(1.5, 0.5),
			sine(2, 0.05),
			sine(1.5, 0.9),
			sine(2, 0.05)
		);
		const pick = pickWindow(computeEnvelope(two, RATE), two.length, 1.5 * RATE);
		expect(pick.start).toBe(5.5 * RATE);
	});

	test("an even signal has no edge to prefer; a short source is kept whole", () => {
		const flat = sine(10, 0.5);
		const pick = pickWindow(computeEnvelope(flat, RATE), flat.length, 2 * RATE);
		expect(pick.onEdge).toBe(false);
		expect(pick.start).toBe(0);
		const short = sine(1, 0.5);
		expect(
			pickWindow(computeEnvelope(short, RATE), short.length, 5 * RATE)
		).toEqual({ onEdge: false, start: 0 });
	});
});

describe("fades and even volume", () => {
	test("fades start and end at silence and leave the middle alone", () => {
		const out = applyFades(new Float32Array(RATE).fill(1), RATE, 10, 150);
		expect(out[0]).toBe(0);
		expect(out.at(-1)).toBe(0);
		// 10 ms in = 80 samples, 150 ms out = 1200 samples.
		expect(out[40]).toBeCloseTo(0.5, 1);
		expect(out[80]).toBe(1);
		expect(out[RATE - 1201]).toBe(1);
		expect(out[RATE - 601]).toBeCloseTo(0.5, 1);
		// Rising all the way in, falling all the way out.
		for (let i = 1; i < 80; i += 1) {
			expect(out[i] ?? 0).toBeGreaterThan(out[i - 1] ?? 0);
		}
	});

	test("fades longer than the clip meet in the middle", () => {
		const out = applyFades(new Float32Array(100).fill(1), RATE, 1000, 1000);
		expect(out[0]).toBe(0);
		expect(out[99]).toBe(0);
		expect(Math.max(...out)).toBeLessThanOrEqual(1);
		expect(out.every((v) => Number.isFinite(v))).toBe(true);
	});

	test("even volume puts the peak at -1 dBFS, up or down", () => {
		const target = dbToGain(-1);
		expect(target).toBeCloseTo(0.891, 3);
		const quiet = sine(1, 0.1);
		const gain = normalizePeak(quiet);
		expect(peakOf(quiet)).toBeCloseTo(target, 4);
		expect(gain).toBeCloseTo(target / 0.1, 1);
		const hot = sine(1, 1);
		normalizePeak(hot);
		expect(peakOf(hot)).toBeCloseTo(target, 4);
		const silence = new Float32Array(100);
		expect(normalizePeak(silence)).toBe(1);
		expect(peakOf(silence)).toBe(0);
	});

	test("a loop's end runs into the sound before its start", () => {
		// A ramp: sample i has the value i / 1000.
		const source = Float32Array.from({ length: 4000 }, (_, i) => i / 1000);
		const loop = loopCrossfade(source, RATE, 1000, 2000, 50);
		expect(loop.length).toBe(2000);
		// 50 ms = 400 samples: untouched before them.
		expect(loop[1599]).toBeCloseTo(2.599, 3);
		// The last sample is (nearly) the one just before the loop's start,
		// so the restart at sample 1000 continues it.
		expect(loop[1999]).toBeCloseTo(0.999, 1);
		expect(Math.abs((loop[1999] ?? 0) - (source[1000] ?? 0))).toBeLessThan(
			0.02
		);
		// No lead-in (the loop starts at 0): cut plain.
		const plain = loopCrossfade(source, RATE, 0, 2000, 50);
		expect(plain[1999]).toBeCloseTo(1.999, 3);
	});

	test("cutSelection: fades for a clip, crossfade for a loop", () => {
		const source = new Float32Array(4000).fill(0.5);
		const settings = {
			crossfadeMs: 50,
			fadeInMs: 10,
			fadeOutMs: 150,
			length: 2000,
			start: 1000,
		};
		const clip = cutSelection(source, RATE, { ...settings, loop: false });
		expect(clip.length).toBe(2000);
		expect(clip[0]).toBe(0);
		expect(clip.at(-1)).toBe(0);
		const loop = cutSelection(source, RATE, { ...settings, loop: true });
		expect(loop[0]).toBe(0.5);
		expect(loop.at(-1)).toBeCloseTo(0.5, 5);
	});
});

describe("resampling and the output file", () => {
	test("resampled length", () => {
		expect(resampledLength(48_000, 48_000, 44_100)).toBe(44_100);
		expect(resampledLength(48_000 * 12, 48_000, 22_050)).toBe(22_050 * 12);
		expect(resampledLength(44_100, 44_100, 22_050)).toBe(22_050);
		expect(resampledLength(0, 48_000, 22_050)).toBe(0);
	});

	test("the linear resampler keeps length, level and pitch", () => {
		const input = sine(1, 0.8, 220, 48_000);
		const down = resampleLinear(input, 48_000, 22_050);
		expect(down.length).toBe(22_050);
		expect(peakOf(down)).toBeGreaterThan(0.75);
		expect(peakOf(down)).toBeLessThanOrEqual(0.8);
		// 220 Hz: 220 rising zero crossings in the second, at either rate.
		const crossings = (s: Float32Array) =>
			s.reduce(
				(n, v, i) => n + (i > 0 && (s[i - 1] ?? 0) < 0 && v >= 0 ? 1 : 0),
				0
			);
		expect(Math.abs(crossings(down) - 220)).toBeLessThanOrEqual(1);
		expect(resampleLinear(input, 48_000, 48_000)).toEqual(input);
		const up = resampleLinear(sine(1, 0.5, 220, 22_050), 22_050, 44_100);
		expect(up.length).toBe(44_100);
		expect(peakOf(up)).toBeCloseTo(0.5, 2);
	});

	test("44.1 kHz up to 10 seconds, 22.05 kHz above; the size is known before rendering", () => {
		expect(cutFacts(48_000 * 5, 48_000)).toEqual({
			bytes: 44 + 44_100 * 5 * 2,
			sampleRate: 44_100,
			seconds: 5,
		});
		expect(cutFacts(48_000 * 10, 48_000).sampleRate).toBe(44_100);
		expect(cutFacts(48_000 * 20, 48_000)).toEqual({
			bytes: 44 + 22_050 * 20 * 2,
			sampleRate: 22_050,
			seconds: 20,
		});
	});

	test("renderCut writes the WAV the server accepts", async () => {
		// No OfflineAudioContext under bun: the linear resampler runs.
		const source = join(sine(1, 0.05, 220, 48_000), sine(12, 0.4, 220, 48_000));
		const cut = await renderCut(
			source,
			48_000,
			{
				crossfadeMs: 0,
				fadeInMs: 10,
				fadeOutMs: 150,
				length: 48_000 * 12,
				loop: false,
				start: 48_000,
			},
			true
		);
		expect(cut.sampleRate).toBe(22_050);
		expect(cut.durationMs).toBe(12_000);
		expect(cut.samples.length).toBe(22_050 * 12);
		expect(peakOf(cut.samples)).toBeCloseTo(dbToGain(-1), 3);
		expect(cut.wav).toEqual(encodeWavPcm16(cut.samples, 22_050));
		expect(cut.wav.length).toBe(cutFacts(48_000 * 12, 48_000).bytes);
		const view = new DataView(cut.wav.buffer);
		expect(view.getUint32(24, true)).toBe(22_050);
		expect(view.getUint32(40, true)).toBe(22_050 * 12 * 2);
	});

	test("the submission page reads the designer's WAV back without Web Audio", () => {
		const original = sine(0.5, 0.6, 200, 44_100);
		const read = readDesignerWav(encodeWavPcm16(original, 44_100));
		expect(read?.sampleRate).toBe(44_100);
		expect(read?.samples.length).toBe(original.length);
		// 16 bit steps: within 1/32768 of what went in.
		const worst = original.reduce(
			(max, value, i) =>
				Math.max(max, Math.abs(value - (read?.samples[i] ?? 0))),
			0
		);
		expect(worst).toBeLessThan(1 / 16_384);
		expect(readDesignerWav(new Uint8Array(100))).toBeNull();
		expect(readDesignerWav(new Uint8Array(10))).toBeNull();
	});
});
