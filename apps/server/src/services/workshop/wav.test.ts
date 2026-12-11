// bun test apps/server/src/services/workshop/wav.test.ts
// The upload validator against the designer's own WAV and every way a file
// can differ from it. Pure: no database.
import { describe, expect, test } from "bun:test";
import { encodeWavPcm16, sineWave } from "@hype/contracts/wav";
import {
	AUDIO_UPLOAD_MAX_BYTES,
	designerKind,
} from "@hype/contracts/workshop-designer";

import { parseDesignerWav, WavError } from "./wav";

const wav = (seconds: number, rate = 44_100) =>
	encodeWavPcm16(sineWave(seconds, rate, 440), rate);

/** The error code `fn` throws, or "ok". */
function codeOf(fn: () => unknown): string {
	try {
		fn();
		return "ok";
	} catch (error) {
		return error instanceof WavError ? error.code : `other: ${String(error)}`;
	}
}

/** A copy of `bytes` with its header edited. */
function patched(bytes: Uint8Array, edit: (view: DataView) => void) {
	const copy = bytes.slice();
	edit(new DataView(copy.buffer));
	return copy;
}

const call = designerKind("battle-call");
const rem = designerKind("rem");

describe("parseDesignerWav", () => {
	test("accepts the designer's WAV and reads its header", () => {
		const bytes = wav(2);
		expect(parseDesignerWav(bytes, call)).toEqual({
			bytes: 44 + 88_200 * 2,
			durationMs: 2000,
			sampleCount: 88_200,
			sampleRate: 44_100,
		});
		expect(parseDesignerWav(wav(15, 22_050), rem)).toMatchObject({
			durationMs: 15_000,
			sampleRate: 22_050,
		});
		// A view into a larger buffer (how a multipart part arrives) reads the same.
		const padded = new Uint8Array(bytes.length + 16);
		padded.set(bytes, 8);
		expect(
			parseDesignerWav(padded.subarray(8, 8 + bytes.length), call).durationMs
		).toBe(2000);
	});

	test("wrong sample rate", () => {
		expect(codeOf(() => parseDesignerWav(wav(1, 48_000), call))).toBe(
			"WAV_SAMPLE_RATE"
		);
		expect(codeOf(() => parseDesignerWav(wav(1, 11_025), call))).toBe(
			"WAV_SAMPLE_RATE"
		);
	});

	test("stereo, 24 bit and non-PCM files", () => {
		const base = wav(1);
		expect(
			codeOf(() =>
				parseDesignerWav(
					patched(base, (v) => v.setUint16(22, 2, true)),
					call
				)
			)
		).toBe("WAV_NOT_MONO");
		expect(
			codeOf(() =>
				parseDesignerWav(
					patched(base, (v) => v.setUint16(34, 24, true)),
					call
				)
			)
		).toBe("WAV_NOT_16_BIT");
		// Format 3 = IEEE float.
		expect(
			codeOf(() =>
				parseDesignerWav(
					patched(base, (v) => v.setUint16(20, 3, true)),
					call
				)
			)
		).toBe("WAV_NOT_PCM");
	});

	test("a header that lies about the length", () => {
		const base = wav(1);
		const dataBytes = base.length - 44;
		// The data chunk claims more samples than the file holds.
		expect(
			codeOf(() =>
				parseDesignerWav(
					patched(base, (v) => v.setUint32(40, dataBytes + 1000, true)),
					call
				)
			)
		).toBe("WAV_LENGTH_MISMATCH");
		// The RIFF size disagrees with the data size.
		expect(
			codeOf(() =>
				parseDesignerWav(
					patched(base, (v) => v.setUint32(4, 36 + dataBytes + 2, true)),
					call
				)
			)
		).toBe("WAV_LENGTH_MISMATCH");
		// Cut short.
		expect(codeOf(() => parseDesignerWav(base.slice(0, -10), call))).toBe(
			"WAV_LENGTH_MISMATCH"
		);
		// Byte rate and block align must follow from the format.
		expect(
			codeOf(() =>
				parseDesignerWav(
					patched(base, (v) => v.setUint32(28, 176_400, true)),
					call
				)
			)
		).toBe("WAV_HEADER_MISMATCH");
	});

	test("trailing junk after the samples", () => {
		const base = wav(1);
		const junk = new Uint8Array(base.length + 8);
		junk.set(base);
		junk.set([0x4c, 0x49, 0x53, 0x54, 0, 0, 0, 0], base.length);
		expect(codeOf(() => parseDesignerWav(junk, call))).toBe(
			"WAV_LENGTH_MISMATCH"
		);
	});

	test("too long for the kind, with a small tolerance", () => {
		expect(codeOf(() => parseDesignerWav(wav(5.04), call))).toBe("ok");
		expect(codeOf(() => parseDesignerWav(wav(5.2), call))).toBe("WAV_TOO_LONG");
		// Without a kind the longest kind's maximum applies (30 s).
		expect(codeOf(() => parseDesignerWav(wav(30, 22_050)))).toBe("ok");
		expect(codeOf(() => parseDesignerWav(wav(31, 22_050)))).toBe(
			"WAV_TOO_LONG"
		);
	});

	test("44.1 kHz is only for clips up to 10 seconds", () => {
		expect(codeOf(() => parseDesignerWav(wav(10, 44_100), rem))).toBe("ok");
		expect(codeOf(() => parseDesignerWav(wav(12, 44_100), rem))).toBe(
			"WAV_RATE_FOR_LENGTH"
		);
		expect(codeOf(() => parseDesignerWav(wav(12, 22_050), rem))).toBe("ok");
	});

	test("too short and too big", () => {
		expect(codeOf(() => parseDesignerWav(wav(0.1), call))).toBe(
			"WAV_TOO_SHORT"
		);
		const big = wav(30, 44_100);
		expect(big.length).toBeGreaterThan(AUDIO_UPLOAD_MAX_BYTES);
		expect(codeOf(() => parseDesignerWav(big, rem))).toBe("AUDIO_TOO_LARGE");
	});

	test("not a RIFF/WAVE file", () => {
		const ogg = new Uint8Array(4096);
		ogg.set([0x4f, 0x67, 0x67, 0x53]);
		const mp3 = new Uint8Array(4096);
		mp3.set([0xff, 0xfb, 0x90, 0x00]);
		for (const bytes of [new Uint8Array(0), new Uint8Array(20), ogg, mp3]) {
			expect(codeOf(() => parseDesignerWav(bytes, call))).toBe("NOT_WAV");
		}
		// RIFF, but an AVI.
		const avi = patched(wav(1), (v) => v.setUint8(8, 0x41));
		expect(codeOf(() => parseDesignerWav(avi, call))).toBe("NOT_WAV");
	});

	test("a WAV with another chunk layout", () => {
		const base = wav(1);
		// An 18 byte fmt chunk (WAVEFORMATEX), as most editors write.
		expect(
			codeOf(() =>
				parseDesignerWav(
					patched(base, (v) => v.setUint32(16, 18, true)),
					call
				)
			)
		).toBe("WAV_LAYOUT");
		// A LIST chunk where the data chunk should start.
		expect(
			codeOf(() =>
				parseDesignerWav(
					patched(base, (v) => v.setUint8(36, 0x4c)),
					call
				)
			)
		).toBe("WAV_LAYOUT");
	});
});
