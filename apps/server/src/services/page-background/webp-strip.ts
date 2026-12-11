// Rebuilds an encoded WebP with its image data only. Bun.Image carries a
// source ICC profile into the WebP it writes, and a container may also hold
// EXIF and XMP; none of that is kept. What stays: the lossy (VP8) or
// lossless (VP8L) bitstream, and the alpha plane (ALPH) of a lossy picture
// with transparency, behind a VP8X header that says only "has alpha".

import { webpChunks } from "./sniff";

const KEPT = new Set(["ALPH", "VP8 ", "VP8L"]);
/** VP8X flag bit: the picture has alpha. */
const VP8X_ALPHA = 0x10;
/** VP8X data: flags, three reserved bytes, canvas width - 1 and height - 1. */
const VP8X_BYTES = 10;

function chunk(type: string, data: Uint8Array): Uint8Array {
	const pad = data.length % 2;
	const out = new Uint8Array(8 + data.length + pad);
	out.set(new TextEncoder().encode(type), 0);
	new DataView(out.buffer).setUint32(4, data.length, true);
	out.set(data, 8);
	return out;
}

/** The WebP without metadata chunks; throws when no bitstream is found. */
export function stripWebp(bytes: Uint8Array): Uint8Array {
	const parts: Uint8Array[] = [];
	let canvas: Uint8Array | null = null;
	let alpha = false;
	let bitstream = false;
	for (const { data, size, type } of webpChunks(bytes)) {
		const body = bytes.subarray(data, data + size);
		if (type === "VP8X" && size >= VP8X_BYTES) {
			canvas = body.slice(4, VP8X_BYTES);
		} else if (KEPT.has(type)) {
			alpha ||= type === "ALPH";
			bitstream ||= type !== "ALPH";
			parts.push(chunk(type, body));
		}
	}
	if (!bitstream) {
		throw new Error("The encoded WebP has no image data");
	}
	if (alpha) {
		if (!canvas) {
			throw new Error("The encoded WebP has alpha but no canvas size");
		}
		const header = new Uint8Array(VP8X_BYTES);
		header[0] = VP8X_ALPHA;
		header.set(canvas, 4);
		parts.unshift(chunk("VP8X", header));
	}
	const length = 12 + parts.reduce((sum, part) => sum + part.length, 0);
	const out = new Uint8Array(length);
	out.set(new TextEncoder().encode("RIFF"), 0);
	new DataView(out.buffer).setUint32(4, length - 8, true);
	out.set(new TextEncoder().encode("WEBP"), 8);
	let at = 12;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}
