// Pictures for the page background tests, built byte by byte so each suite
// knows exactly what it sends: plain and animated PNGs, a PNG whose header
// claims a size it does not hold, a JPEG with an EXIF block, still and
// animated WebPs, and things that are not pictures at all. Test-only.

import { crc32, deflateSync } from "node:zlib";

import { Image } from "bun";

/** Text planted in metadata; it must never come back out of the server. */
export const PLANTED = "PLANTED-METADATA-7f3c";

const text = (value: string) => new TextEncoder().encode(value);

function join(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
	const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
	const out = new Uint8Array(12 + data.length);
	const view = new DataView(out.buffer);
	view.setUint32(0, data.length);
	out.set(text(type), 4);
	out.set(data, 8);
	// setUint32 stores the checksum as an unsigned 32-bit value.
	view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
	return out;
}

function ihdr(width: number, height: number, alpha = false): Uint8Array {
	const data = new Uint8Array(13);
	const view = new DataView(data.buffer);
	view.setUint32(0, width);
	view.setUint32(4, height);
	data[8] = 8; // bit depth
	data[9] = alpha ? 6 : 2; // truecolour RGBA or RGB
	return pngChunk("IHDR", data);
}

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

/** Rows of a gradient, each led by its filter byte; alpha fades left to right. */
function gradient(width: number, height: number, alpha: boolean): Uint8Array {
	const channels = alpha ? 4 : 3;
	const row = width * channels + 1;
	const raw = new Uint8Array(row * height);
	for (let y = 0; y < height; y += 1) {
		for (let x = 0; x < width; x += 1) {
			const at = y * row + 1 + x * channels;
			raw[at] = x % 256;
			raw[at + 1] = y % 256;
			raw[at + 2] = 128;
			if (alpha) {
				raw[at + 3] = Math.round((255 * x) / Math.max(1, width - 1));
			}
		}
	}
	return raw;
}

export interface PngOptions {
	/** RGBA with a see-through left edge. */
	alpha?: boolean;
	/** An APNG animation control chunk ahead of the image data. */
	animated?: boolean;
	/** A tEXt comment and an ICC profile carrying PLANTED. */
	metadata?: boolean;
}

/** A real PNG of `width` x `height`. */
export function png(
	width: number,
	height: number,
	{ alpha = false, animated = false, metadata = false }: PngOptions = {}
): Uint8Array<ArrayBuffer> {
	const extra: Uint8Array[] = [];
	if (animated) {
		// Two frames, played forever.
		extra.push(pngChunk("acTL", new Uint8Array([0, 0, 0, 2, 0, 0, 0, 0])));
	}
	if (metadata) {
		extra.push(pngChunk("tEXt", text(`Comment\0${PLANTED}`)));
		const profile = deflateSync(join([text(PLANTED), new Uint8Array(200)]));
		extra.push(
			pngChunk("iCCP", join([text("p"), new Uint8Array([0, 0]), profile]))
		);
	}
	return join([
		PNG_SIGNATURE,
		ihdr(width, height, alpha),
		...extra,
		pngChunk("IDAT", deflateSync(gradient(width, height, alpha))),
		pngChunk("IEND", new Uint8Array()),
	]);
}

/**
 * A PNG whose header claims `width` x `height` but whose data is a few
 * bytes: what a decompression bomb looks like to a header check.
 */
export function pngClaiming(
	width: number,
	height: number
): Uint8Array<ArrayBuffer> {
	return join([
		PNG_SIGNATURE,
		ihdr(width, height),
		pngChunk("IDAT", deflateSync(new Uint8Array(64))),
		pngChunk("IEND", new Uint8Array()),
	]);
}

/** A JPEG with an EXIF block that carries PLANTED. */
export async function jpegWithExif(
	width: number,
	height: number
): Promise<Uint8Array<ArrayBuffer>> {
	const jpeg = await new Image(png(width, height)).jpeg().bytes();
	// Big-endian TIFF header, an empty first directory, then the text.
	const tiff = join([
		text("MM"),
		new Uint8Array([0, 42, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0]),
		text(PLANTED),
	]);
	const body = join([text("Exif\0\0"), tiff]);
	const app1 = new Uint8Array(4 + body.length);
	app1.set([0xff, 0xe1], 0);
	new DataView(app1.buffer).setUint16(2, body.length + 2);
	app1.set(body, 4);
	return join([jpeg.subarray(0, 2), app1, jpeg.subarray(2)]);
}

/** A still WebP of `width` x `height`. */
export function webp(width: number, height: number): Promise<Uint8Array> {
	return new Image(png(width, height)).webp({ quality: 80 }).bytes();
}

function riffChunk(type: string, data: Uint8Array): Uint8Array {
	const pad = data.length % 2;
	const out = new Uint8Array(8 + data.length + pad);
	out.set(text(type), 0);
	new DataView(out.buffer).setUint32(4, data.length, true);
	out.set(data, 8);
	return out;
}

/** An animated WebP container: VP8X with the animation flag, ANIM and a frame. */
export function animatedWebp(): Uint8Array<ArrayBuffer> {
	const vp8x = new Uint8Array(10);
	vp8x[0] = 0x02;
	vp8x[4] = 63; // canvas 64 x 64
	vp8x[7] = 63;
	const body = join([
		text("WEBP"),
		riffChunk("VP8X", vp8x),
		riffChunk("ANIM", new Uint8Array(6)),
		riffChunk("ANMF", new Uint8Array(16)),
	]);
	const head = new Uint8Array(8);
	head.set(text("RIFF"), 0);
	new DataView(head.buffer).setUint32(4, body.length, true);
	return join([head, body]);
}

/** Bytes that are not a picture, with what they are. */
export const NOT_PICTURES: { bytes: Uint8Array<ArrayBuffer>; name: string }[] =
	[
		{
			bytes: text(
				`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`
			),
			name: "SVG",
		},
		{ bytes: join([text("GIF89a"), new Uint8Array(32)]), name: "GIF" },
		{ bytes: text("<!doctype html><title>x</title>"), name: "HTML" },
		{ bytes: new Uint8Array(), name: "an empty file" },
	];

/** A file of `bytes` random bytes that starts like a PNG. */
export function pngSized(bytes: number): Uint8Array<ArrayBuffer> {
	const out = new Uint8Array(bytes);
	crypto.getRandomValues(out.subarray(0, Math.min(bytes, 65_536)));
	out.set(PNG_SIGNATURE, 0);
	return out;
}

/** The ASCII of a picture's bytes, to look for planted text. */
export const asText = (bytes: Uint8Array): string =>
	new TextDecoder("latin1").decode(bytes);
