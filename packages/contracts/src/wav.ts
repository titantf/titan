/**
 * RIFF/WAVE writer for the one format the Item Designer produces: PCM,
 * mono, 16 bit. The browser encodes a cut with it, the server's upload
 * validator (`apps/server/src/services/workshop/wav.ts`) accepts exactly
 * this layout, and the demo seed and the tests build their sounds with it.
 * No imports: client components load it without pulling zod.
 */

/** Bytes before the samples: RIFF header, one `fmt ` chunk, the `data` header. */
export const WAV_HEADER_BYTES = 44;
/** Bytes per sample (16 bit, one channel). */
export const WAV_BYTES_PER_SAMPLE = 2;

/** Size of the file that holds `sampleCount` samples. */
export const wavByteLength = (sampleCount: number): number =>
	WAV_HEADER_BYTES + sampleCount * WAV_BYTES_PER_SAMPLE;

function ascii(view: DataView, offset: number, text: string): void {
	for (let i = 0; i < text.length; i += 1) {
		view.setUint8(offset + i, text.charCodeAt(i));
	}
}

/** A float sample in [-1, 1] as a signed 16 bit integer (clipped, NaN is silence). */
export function toPcm16(sample: number): number {
	if (Number.isNaN(sample)) {
		return 0;
	}
	const s = Math.max(-1, Math.min(1, sample));
	return Math.round(s < 0 ? s * 32_768 : s * 32_767);
}

/**
 * Float samples in [-1, 1] to the bytes of a mono 16 bit PCM WAV file:
 * the 44 byte canonical header (no extra chunks) and little-endian samples.
 */
export function encodeWavPcm16(
	samples: ArrayLike<number>,
	sampleRate: number
): Uint8Array<ArrayBuffer> {
	const dataBytes = samples.length * WAV_BYTES_PER_SAMPLE;
	const out = new Uint8Array(WAV_HEADER_BYTES + dataBytes);
	const view = new DataView(out.buffer);
	ascii(view, 0, "RIFF");
	view.setUint32(4, 36 + dataBytes, true);
	ascii(view, 8, "WAVE");
	ascii(view, 12, "fmt ");
	view.setUint32(16, 16, true);
	// Format 1 = integer PCM, one channel.
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * WAV_BYTES_PER_SAMPLE, true);
	view.setUint16(32, WAV_BYTES_PER_SAMPLE, true);
	view.setUint16(34, 16, true);
	ascii(view, 36, "data");
	view.setUint32(40, dataBytes, true);
	for (let i = 0; i < samples.length; i += 1) {
		view.setInt16(
			WAV_HEADER_BYTES + i * WAV_BYTES_PER_SAMPLE,
			toPcm16(samples[i] ?? 0),
			true
		);
	}
	return out;
}

/** A sine tone (demo seed, tests): `seconds` long, `amplitude` in [0, 1]. */
export function sineWave(
	seconds: number,
	sampleRate: number,
	hz: number,
	amplitude = 0.5
): Float32Array<ArrayBuffer> {
	const out = new Float32Array(Math.round(seconds * sampleRate));
	const step = (2 * Math.PI * hz) / sampleRate;
	for (let i = 0; i < out.length; i += 1) {
		out[i] = Math.sin(i * step) * amplitude;
	}
	return out;
}
