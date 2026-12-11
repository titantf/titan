/**
 * Pixels of the capture rig: TF2's `screenshot` writes TGA (uncompressed or
 * RLE, 24 or 32 bit), the overview is pasted together from tiles, and every
 * picture gets its average colour (`tint`, painted while it loads).
 * Images here are RGBA, 8 bits per channel, rows top to bottom.
 */
import { bitField, hasBit } from "./bits";

export interface Rgba {
	data: Uint8Array;
	height: number;
	width: number;
}

const TGA_HEADER = 18;
const TGA_TRUECOLOR = 2;
const TGA_TRUECOLOR_RLE = 10;
/** Image descriptor bit 5 (0x20): rows run top to bottom. */
const TGA_TOP_LEFT_BIT = 5;

export function blank(width: number, height: number): Rgba {
	return { data: new Uint8Array(width * height * 4), height, width };
}

/** Decodes a true-colour TGA (types 2 and 10, 24 or 32 bit). */
export function decodeTga(bytes: Uint8Array): Rgba {
	if (bytes.length < TGA_HEADER) {
		throw new Error("TGA: file too short");
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const idLength = bytes[0] ?? 0;
	const colorMapType = bytes[1] ?? 0;
	const type = bytes[2] ?? 0;
	const width = view.getUint16(12, true);
	const height = view.getUint16(14, true);
	const bpp = bytes[16] ?? 0;
	const descriptor = bytes[17] ?? 0;
	if (
		colorMapType !== 0 ||
		!(type === TGA_TRUECOLOR || type === TGA_TRUECOLOR_RLE)
	) {
		throw new Error(
			`TGA: unsupported image type ${type} (colour map ${colorMapType})`
		);
	}
	if (bpp !== 24 && bpp !== 32) {
		throw new Error(`TGA: unsupported ${bpp} bits per pixel`);
	}
	const step = bpp / 8;
	const pixels = width * height;
	const raw = new Uint8Array(pixels * step);
	let src = TGA_HEADER + idLength;
	if (type === TGA_TRUECOLOR) {
		if (bytes.length < src + raw.length) {
			throw new Error("TGA: pixel data cut short");
		}
		raw.set(bytes.subarray(src, src + raw.length));
	} else {
		let dst = 0;
		while (dst < raw.length) {
			const head = bytes[src];
			src += 1;
			if (head === undefined) {
				throw new Error("TGA: RLE data cut short");
			}
			// A packet head: the high bit marks a run, the low 7 bits count - 1.
			const count = bitField(head, 0, 7) + 1;
			if (hasBit(head, 7)) {
				const px = bytes.subarray(src, src + step);
				src += step;
				for (let i = 0; i < count; i += 1, dst += step) {
					raw.set(px, dst);
				}
			} else {
				raw.set(bytes.subarray(src, src + count * step), dst);
				src += count * step;
				dst += count * step;
			}
		}
	}
	const out = blank(width, height);
	const topDown = hasBit(descriptor, TGA_TOP_LEFT_BIT);
	for (let y = 0; y < height; y += 1) {
		const row = topDown ? y : height - 1 - y;
		for (let x = 0; x < width; x += 1) {
			const s = (row * width + x) * step;
			const d = (y * width + x) * 4;
			out.data[d] = raw[s + 2] ?? 0;
			out.data[d + 1] = raw[s + 1] ?? 0;
			out.data[d + 2] = raw[s] ?? 0;
			out.data[d + 3] = step === 4 ? (raw[s + 3] ?? 255) : 255;
		}
	}
	return out;
}

/** A rectangle of `image`. */
export function crop(
	image: Rgba,
	x: number,
	y: number,
	width: number,
	height: number
): Rgba {
	if (x < 0 || y < 0 || x + width > image.width || y + height > image.height) {
		throw new Error(
			`crop ${width}x${height}+${x}+${y} is outside the ${image.width}x${image.height} image`
		);
	}
	const out = blank(width, height);
	for (let row = 0; row < height; row += 1) {
		const from = ((y + row) * image.width + x) * 4;
		out.data.set(image.data.subarray(from, from + width * 4), row * width * 4);
	}
	return out;
}

/** Copies `tile` into `target` with its top-left corner at (x, y). */
export function paste(target: Rgba, tile: Rgba, x: number, y: number) {
	if (
		x < 0 ||
		y < 0 ||
		x + tile.width > target.width ||
		y + tile.height > target.height
	) {
		throw new Error(
			`paste of ${tile.width}x${tile.height} at ${x},${y} is outside the ${target.width}x${target.height} image`
		);
	}
	for (let row = 0; row < tile.height; row += 1) {
		target.data.set(
			tile.data.subarray(row * tile.width * 4, (row + 1) * tile.width * 4),
			((y + row) * target.width + x) * 4
		);
	}
}

/**
 * Makes the overview camera's empty space transparent. Outside the map the
 * engine clears to pure green (0, 255, 0); anti-aliased edges blend into it,
 * so near-pure greens go too. TF2 has no surface that saturated.
 */
export function clearOverviewGreen(image: Rgba): number {
	let cleared = 0;
	const d = image.data;
	for (let i = 0; i < d.length; i += 4) {
		const r = d[i] ?? 0;
		const g = d[i + 1] ?? 0;
		const b = d[i + 2] ?? 0;
		if (g >= 200 && r <= 40 && b <= 40) {
			d[i + 3] = 0;
			cleared += 1;
		}
	}
	return cleared;
}

function hex(n: number): string {
	return Math.round(n).toString(16).padStart(2, "0");
}

/** Average colour of the visible pixels, `#rrggbb`; null when none are visible. */
export function averageColour(image: Rgba): string | null {
	let r = 0;
	let g = 0;
	let b = 0;
	let n = 0;
	const d = image.data;
	for (let i = 0; i < d.length; i += 4) {
		if ((d[i + 3] ?? 0) >= 128) {
			r += d[i] ?? 0;
			g += d[i + 1] ?? 0;
			b += d[i + 2] ?? 0;
			n += 1;
		}
	}
	return n === 0 ? null : `#${hex(r / n)}${hex(g / n)}${hex(b / n)}`;
}

/** Share of pixels that are visible (alpha >= 128). */
export function visibleShare(image: Rgba): number {
	let n = 0;
	for (let i = 3; i < image.data.length; i += 4) {
		if ((image.data[i] ?? 0) >= 128) {
			n += 1;
		}
	}
	return n / (image.width * image.height);
}

/** Spread of the brightness: near 0 for a black, white or one-colour frame (a failed shot). */
export function brightnessSpread(image: Rgba): number {
	let sum = 0;
	let sumSq = 0;
	let n = 0;
	const d = image.data;
	// Every 16th pixel is plenty for a check.
	for (let i = 0; i < d.length; i += 64) {
		if ((d[i + 3] ?? 0) < 128) {
			continue;
		}
		const y =
			0.299 * (d[i] ?? 0) + 0.587 * (d[i + 1] ?? 0) + 0.114 * (d[i + 2] ?? 0);
		sum += y;
		sumSq += y * y;
		n += 1;
	}
	if (n === 0) {
		return 0;
	}
	const mean = sum / n;
	return Math.sqrt(Math.max(0, sumSq / n - mean * mean));
}
