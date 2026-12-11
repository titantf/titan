// An animated GIF from RGBA frames: one fixed palette of 252 colours (six
// reds, seven greens, six blues) with ordered dithering, so no frame needs a
// palette of its own and frames encode as fast as they come; LZW as GIF89a
// wants it, and a loop forever.

const REDS = 6;
const GREENS = 7;
const BLUES = 6;
/** 4x4 Bayer thresholds, 0 to 15. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const MIN_CODE_SIZE = 8;
const CLEAR = 256;
const END = 257;
const MAX_CODES = 4096;

/** The palette, 256 entries of RGB (the last four unused, black). */
function palette(): Uint8Array<ArrayBuffer> {
	const out = new Uint8Array(256 * 3);
	let at = 0;
	for (let r = 0; r < REDS; r += 1) {
		for (let g = 0; g < GREENS; g += 1) {
			for (let b = 0; b < BLUES; b += 1) {
				out[at] = Math.round((r * 255) / (REDS - 1));
				out[at + 1] = Math.round((g * 255) / (GREENS - 1));
				out[at + 2] = Math.round((b * 255) / (BLUES - 1));
				at += 3;
			}
		}
	}
	return out;
}

function level(value: number, levels: number, threshold: number): number {
	const steps = levels - 1;
	const scaled = (value / 255) * steps + threshold;
	return Math.min(steps, Math.max(0, Math.floor(scaled)));
}

/** Palette indices for an RGBA frame, dithered. */
export function quantize(
	rgba: Uint8ClampedArray,
	width: number,
	height: number
): Uint8Array {
	const out = new Uint8Array(width * height);
	for (let y = 0; y < height; y += 1) {
		for (let x = 0; x < width; x += 1) {
			const threshold = ((BAYER[(y % 4) * 4 + (x % 4)] ?? 0) + 0.5) / 16;
			const i = (y * width + x) * 4;
			const r = level(rgba[i] ?? 0, REDS, threshold);
			const g = level(rgba[i + 1] ?? 0, GREENS, threshold);
			const b = level(rgba[i + 2] ?? 0, BLUES, threshold);
			out[y * width + x] = (r * GREENS + g) * BLUES + b;
		}
	}
	return out;
}

/** Bits written least significant first, as GIF packs its codes. */
function bitWriter() {
	const bytes: number[] = [];
	let pending = 0;
	let count = 0;
	return {
		bytes,
		flush() {
			if (count > 0) {
				bytes.push(pending % 256);
			}
		},
		write(code: number, size: number) {
			pending += code * 2 ** count;
			count += size;
			while (count >= 8) {
				bytes.push(pending % 256);
				pending = Math.floor(pending / 256);
				count -= 8;
			}
		},
	};
}

/** GIF's LZW of one frame's indices, before it is cut into sub-blocks. */
export function lzw(indices: Uint8Array): number[] {
	const out = bitWriter();
	let size = MIN_CODE_SIZE + 1;
	let next = END + 1;
	let table = new Map<number, number>();
	out.write(CLEAR, size);
	let current = indices[0] ?? 0;
	for (let i = 1; i < indices.length; i += 1) {
		const k = indices[i] ?? 0;
		const key = current * 256 + k;
		const found = table.get(key);
		if (found !== undefined) {
			current = found;
			continue;
		}
		out.write(current, size);
		if (next === MAX_CODES) {
			out.write(CLEAR, size);
			next = END + 1;
			size = MIN_CODE_SIZE + 1;
			table = new Map();
		} else {
			if (next >= 2 ** size) {
				size += 1;
			}
			table.set(key, next);
			next += 1;
		}
		current = k;
	}
	out.write(current, size);
	out.write(END, size);
	out.flush();
	return out.bytes;
}

function le16(value: number): number[] {
	return [value % 256, Math.floor(value / 256) % 256];
}

function subBlocks(data: readonly number[]): number[] {
	const out: number[] = [];
	for (let at = 0; at < data.length; at += 255) {
		const block = data.slice(at, at + 255);
		out.push(block.length, ...block);
	}
	out.push(0);
	return out;
}

export interface GifWriter {
	/** One frame of RGBA pixels, the writer's size. */
	add: (rgba: Uint8ClampedArray) => void;
	finish: () => Blob;
}

/** A looping GIF of this size; each frame shows for `delay` seconds (GIF
 * counts in hundredths). */
export function createGifWriter(
	width: number,
	height: number,
	delay: number
): GifWriter {
	const hundredths = Math.max(2, Math.round(delay * 100));
	const parts: Uint8Array<ArrayBuffer>[] = [
		Uint8Array.from([
			...new TextEncoder().encode("GIF89a"),
			...le16(width),
			...le16(height),
			// A global table of 256 colours, 8 bits each.
			0xf7,
			0,
			0,
		]),
		palette(),
		Uint8Array.from([
			0x21,
			0xff,
			0x0b,
			...new TextEncoder().encode("NETSCAPE2.0"),
			3,
			1,
			...le16(0),
			0,
		]),
	];
	return {
		add(rgba) {
			const indices = quantize(rgba, width, height);
			parts.push(
				Uint8Array.from([
					// Graphic control: each frame replaces the last.
					0x21,
					0xf9,
					4,
					0x04,
					...le16(hundredths),
					0,
					0,
					// Image descriptor: the whole screen, no local table.
					0x2c,
					...le16(0),
					...le16(0),
					...le16(width),
					...le16(height),
					0,
					MIN_CODE_SIZE,
				]),
				Uint8Array.from(subBlocks(lzw(indices)))
			);
		},
		finish() {
			return new Blob([...parts, Uint8Array.of(0x3b)], { type: "image/gif" });
		},
	};
}
