// Upload validator of the Item Designer's sounds (pure, no DB).
//
// The upload route accepts one thing only: the WAV the designer writes
// (`encodeWavPcm16` in @hype/contracts/wav): a 44 byte RIFF/WAVE header with
// one 16 byte `fmt ` chunk and the `data` chunk, integer PCM, one channel,
// 16 bit, 44.1 or 22.05 kHz, and nothing after the samples. The header is
// read here byte by byte; no audio library touches a player's file.
import { WAV_BYTES_PER_SAMPLE, WAV_HEADER_BYTES } from "@hype/contracts/wav";
import type { DesignerKind } from "@hype/contracts/workshop-designer";
import {
	AUDIO_UPLOAD_MAX_BYTES,
	SOUND_MAX_SECONDS,
	SOUND_MIN_SECONDS,
	SOUND_RATE_SHORT,
	SOUND_RATES,
	SOUND_SHORT_MAX_SECONDS,
	SOUND_TOLERANCE_MS,
} from "@hype/contracts/workshop-designer";

export type WavErrorCode =
	| "AUDIO_TOO_LARGE"
	| "NOT_WAV"
	| "WAV_LAYOUT"
	| "WAV_NOT_PCM"
	| "WAV_NOT_MONO"
	| "WAV_NOT_16_BIT"
	| "WAV_SAMPLE_RATE"
	| "WAV_HEADER_MISMATCH"
	| "WAV_LENGTH_MISMATCH"
	| "WAV_TOO_SHORT"
	| "WAV_TOO_LONG"
	| "WAV_RATE_FOR_LENGTH";

/** Why a file is not a designer sound. `code` is the API error code. */
export class WavError extends Error {
	readonly code: WavErrorCode;
	constructor(code: WavErrorCode, message: string) {
		super(message);
		this.name = "WavError";
		this.code = code;
	}
}

export interface WavInfo {
	bytes: number;
	durationMs: number;
	sampleCount: number;
	sampleRate: number;
}

const tag = (bytes: Uint8Array, offset: number): string =>
	String.fromCharCode(...bytes.subarray(offset, offset + 4));

/** The sample format of the fmt chunk: 16 bit mono PCM at a sound rate. Returns the rate. */
function checkSampleFormat(view: DataView): number {
	if (view.getUint16(20, true) !== 1) {
		throw new WavError("WAV_NOT_PCM", "The sound must be uncompressed PCM");
	}
	if (view.getUint16(22, true) !== 1) {
		throw new WavError("WAV_NOT_MONO", "The sound must be mono");
	}
	if (view.getUint16(34, true) !== 16) {
		throw new WavError("WAV_NOT_16_BIT", "The sound must be 16 bit");
	}
	const sampleRate = view.getUint32(24, true);
	if (!(SOUND_RATES as readonly number[]).includes(sampleRate)) {
		throw new WavError(
			"WAV_SAMPLE_RATE",
			`The sample rate must be ${SOUND_RATES.join(" or ")} Hz`
		);
	}
	if (
		view.getUint32(28, true) !== sampleRate * WAV_BYTES_PER_SAMPLE ||
		view.getUint16(32, true) !== WAV_BYTES_PER_SAMPLE
	) {
		throw new WavError(
			"WAV_HEADER_MISMATCH",
			"The WAV header contradicts itself"
		);
	}
	return sampleRate;
}

/**
 * Check `bytes` against the designer's WAV layout and the limits of `kind`
 * (any kind's when omitted). Returns what the header says; throws `WavError`.
 */
export function parseDesignerWav(
	bytes: Uint8Array,
	kind?: Pick<DesignerKind, "label" | "maxSeconds" | "minSeconds">
): WavInfo {
	if (bytes.length > AUDIO_UPLOAD_MAX_BYTES) {
		throw new WavError(
			"AUDIO_TOO_LARGE",
			`The sound is larger than ${AUDIO_UPLOAD_MAX_BYTES} bytes`
		);
	}
	if (
		bytes.length < WAV_HEADER_BYTES ||
		tag(bytes, 0) !== "RIFF" ||
		tag(bytes, 8) !== "WAVE"
	) {
		throw new WavError("NOT_WAV", "This is not a WAV file");
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (
		tag(bytes, 12) !== "fmt " ||
		view.getUint32(16, true) !== 16 ||
		tag(bytes, 36) !== "data"
	) {
		throw new WavError(
			"WAV_LAYOUT",
			"Only the WAV file the Item Designer writes is accepted"
		);
	}
	const sampleRate = checkSampleFormat(view);
	const dataBytes = view.getUint32(40, true);
	if (
		bytes.length !== WAV_HEADER_BYTES + dataBytes ||
		view.getUint32(4, true) !== 36 + dataBytes ||
		dataBytes % WAV_BYTES_PER_SAMPLE !== 0
	) {
		throw new WavError(
			"WAV_LENGTH_MISMATCH",
			"The length in the WAV header does not match the file"
		);
	}
	const sampleCount = dataBytes / WAV_BYTES_PER_SAMPLE;
	const durationMs = Math.round((sampleCount / sampleRate) * 1000);
	const minSeconds = kind?.minSeconds ?? SOUND_MIN_SECONDS;
	if (durationMs < minSeconds * 1000 - SOUND_TOLERANCE_MS) {
		throw new WavError(
			"WAV_TOO_SHORT",
			`The sound must be at least ${minSeconds} seconds long`
		);
	}
	const maxSeconds = kind?.maxSeconds ?? SOUND_MAX_SECONDS;
	if (durationMs > maxSeconds * 1000 + SOUND_TOLERANCE_MS) {
		throw new WavError(
			"WAV_TOO_LONG",
			kind
				? `A ${kind.label} can be at most ${maxSeconds} seconds long`
				: `The sound can be at most ${maxSeconds} seconds long`
		);
	}
	if (
		sampleRate === SOUND_RATE_SHORT &&
		durationMs > SOUND_SHORT_MAX_SECONDS * 1000 + SOUND_TOLERANCE_MS
	) {
		throw new WavError(
			"WAV_RATE_FOR_LENGTH",
			`A sound longer than ${SOUND_SHORT_MAX_SECONDS} seconds must be 22050 Hz`
		);
	}
	return { bytes: bytes.length, durationMs, sampleCount, sampleRate };
}
