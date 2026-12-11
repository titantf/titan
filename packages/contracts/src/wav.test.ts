// The WAV the Item Designer writes, byte for byte: the upload route accepts
// exactly this layout (apps/server/src/services/workshop/wav.ts).
import { describe, expect, test } from "bun:test";

import { encodeWavPcm16, sineWave, toPcm16, wavByteLength } from "./wav";

describe("encodeWavPcm16", () => {
	test("the 44 byte header and the samples, byte for byte", () => {
		const bytes = encodeWavPcm16([0, 1, -1, 0.5], 44_100);
		// biome-ignore format: one header field per line
		expect([...bytes]).toEqual([
			0x52, 0x49, 0x46, 0x46, // "RIFF"
			0x2c, 0x00, 0x00, 0x00, // 36 + 8 data bytes
			0x57, 0x41, 0x56, 0x45, // "WAVE"
			0x66, 0x6d, 0x74, 0x20, // "fmt "
			0x10, 0x00, 0x00, 0x00, // fmt chunk: 16 bytes
			0x01, 0x00, // PCM
			0x01, 0x00, // mono
			0x44, 0xac, 0x00, 0x00, // 44100 Hz
			0x88, 0x58, 0x01, 0x00, // 88200 bytes per second
			0x02, 0x00, // block align
			0x10, 0x00, // 16 bit
			0x64, 0x61, 0x74, 0x61, // "data"
			0x08, 0x00, 0x00, 0x00, // 4 samples
			0x00, 0x00, // 0
			0xff, 0x7f, // +1 → 32767
			0x00, 0x80, // -1 → -32768
			0x00, 0x40, // 0.5 → 16384
		]);
	});

	test("22.05 kHz, clipping and length", () => {
		const bytes = encodeWavPcm16(sineWave(1, 22_050, 440), 22_050);
		expect(bytes.length).toBe(wavByteLength(22_050));
		expect(bytes.length).toBe(44 + 44_100);
		expect([...bytes.subarray(24, 32)]).toEqual([
			0x22, 0x56, 0x00, 0x00, 0x44, 0xac, 0x00, 0x00,
		]);
		expect(toPcm16(2)).toBe(32_767);
		expect(toPcm16(-2)).toBe(-32_768);
		expect(toPcm16(Number.NaN)).toBe(0);
	});
});
