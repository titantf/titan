/**
 * Reads the Item Designer's own WAV (mono 16 bit PCM, the layout
 * `encodeWavPcm16` writes) back into samples, without an AudioContext: the
 * submission page draws a sound's waveform before anyone has pressed play.
 */
import { WAV_BYTES_PER_SAMPLE, WAV_HEADER_BYTES } from "@hype/contracts/wav";

/** Reads the four-letter chunk tags ("RIFF", "WAVE", "data"). */
const TAGS = new TextDecoder();

export interface DecodedWav {
	sampleRate: number;
	samples: Float32Array;
}

/** The samples of a designer WAV, or null when the bytes are not one. */
export function readDesignerWav(bytes: Uint8Array): DecodedWav | null {
	if (bytes.length < WAV_HEADER_BYTES) {
		return null;
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const tag = (offset: number) =>
		TAGS.decode(bytes.subarray(offset, offset + 4));
	if (
		tag(0) !== "RIFF" ||
		tag(8) !== "WAVE" ||
		tag(36) !== "data" ||
		view.getUint16(20, true) !== 1 ||
		view.getUint16(22, true) !== 1 ||
		view.getUint16(34, true) !== 16
	) {
		return null;
	}
	const count = Math.floor(
		Math.min(view.getUint32(40, true), bytes.length - WAV_HEADER_BYTES) /
			WAV_BYTES_PER_SAMPLE
	);
	const samples = new Float32Array(count);
	for (let i = 0; i < count; i += 1) {
		samples[i] =
			view.getInt16(WAV_HEADER_BYTES + i * WAV_BYTES_PER_SAMPLE, true) / 32_768;
	}
	return { sampleRate: view.getUint32(24, true), samples };
}
