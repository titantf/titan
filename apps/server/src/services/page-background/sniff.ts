// What an uploaded page background is, read from its bytes alone: the type
// the request declares is never trusted. PNG, JPEG and still WebP pass;
// anything else (SVG, GIF, HTML, a renamed file) is not a picture, and an
// animated PNG or WebP is refused before anything is decoded.

import type { PictureType } from "../social/news/media";

export { type PictureType, sniffPicture } from "../social/news/media";

const PNG_SIGNATURE_BYTES = 8;
/** Length, type and CRC around every PNG chunk's data. */
const PNG_CHUNK_FRAME = 12;
/** "RIFF", size, "WEBP". */
const RIFF_HEADER_BYTES = 12;
/** Fourcc and size in front of every RIFF chunk's data. */
const RIFF_CHUNK_HEADER = 8;
/** VP8X flag bit of an animated WebP. */
const VP8X_ANIMATION = 0x02;

const ascii = (bytes: Uint8Array, at: number) =>
	String.fromCharCode(
		bytes[at] ?? 0,
		bytes[at + 1] ?? 0,
		bytes[at + 2] ?? 0,
		bytes[at + 3] ?? 0
	);

const view = (bytes: Uint8Array) =>
	new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** An APNG: an `acTL` chunk ahead of the first image data. */
function isAnimatedPng(bytes: Uint8Array): boolean {
	const data = view(bytes);
	let at = PNG_SIGNATURE_BYTES;
	while (at + PNG_CHUNK_FRAME <= bytes.length) {
		const type = ascii(bytes, at + 4);
		if (type === "acTL") {
			return true;
		}
		if (type === "IDAT" || type === "IEND") {
			return false;
		}
		at += PNG_CHUNK_FRAME + data.getUint32(at);
	}
	return false;
}

/** The RIFF chunks of a WebP: fourcc, where its data starts, its length. */
export function* webpChunks(
	bytes: Uint8Array
): Generator<{ data: number; size: number; type: string }> {
	const data = view(bytes);
	let at = RIFF_HEADER_BYTES;
	while (at + RIFF_CHUNK_HEADER <= bytes.length) {
		const size = data.getUint32(at + 4, true);
		yield { data: at + RIFF_CHUNK_HEADER, size, type: ascii(bytes, at) };
		// Chunks are padded to an even length.
		at += RIFF_CHUNK_HEADER + size + (size % 2);
	}
}

/** An animated WebP: the VP8X animation flag, or any animation chunk. */
function isAnimatedWebp(bytes: Uint8Array): boolean {
	for (const chunk of webpChunks(bytes)) {
		if (chunk.type === "ANIM" || chunk.type === "ANMF") {
			return true;
		}
		if (
			chunk.type === "VP8X" &&
			// biome-ignore lint/suspicious/noBitwiseOperators: the animation flag is one bit of the VP8X flags byte
			((bytes[chunk.data] ?? 0) & VP8X_ANIMATION) !== 0
		) {
			return true;
		}
	}
	return false;
}

/** Whether a picture of `type` holds more than one frame. */
export function isAnimated(bytes: Uint8Array, type: PictureType): boolean {
	if (type === "image/png") {
		return isAnimatedPng(bytes);
	}
	if (type === "image/webp") {
		return isAnimatedWebp(bytes);
	}
	return false;
}
