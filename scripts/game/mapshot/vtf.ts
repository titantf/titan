/**
 * Valve texture files (VTF 7.0 to 7.5): the largest mipmap of the first frame
 * and face, as RGBA. Enough for a map's own overview picture
 * (materials/overviews/<map>.vtf): DXT1, DXT3, DXT5 and the plain 24 and 32
 * bit formats.
 */
import { bitField, hasBit, shiftDown } from "./bits";
import type { Rgba } from "./image";
import { blank } from "./image";

const VTF_SIGNATURE = 0x00_46_54_56; // "VTF\0" little endian
const RESOURCE_HIGH_RES = 0x30;

/** Image formats by their VTF number: bytes per pixel, or the DXT block size. */
const FORMATS: Record<number, { block?: 8 | 16; bpp?: number; name: string }> =
	{
		0: { bpp: 4, name: "RGBA8888" },
		1: { bpp: 4, name: "ABGR8888" },
		2: { bpp: 3, name: "RGB888" },
		3: { bpp: 3, name: "BGR888" },
		11: { bpp: 4, name: "ARGB8888" },
		12: { bpp: 4, name: "BGRA8888" },
		13: { block: 8, name: "DXT1" },
		14: { block: 16, name: "DXT3" },
		15: { block: 16, name: "DXT5" },
		16: { bpp: 4, name: "BGRX8888" },
		20: { block: 8, name: "DXT1_ONEBITALPHA" },
	};

/** Byte size of one image of `format` at this size. */
export function imageBytes(
	format: number,
	width: number,
	height: number
): number {
	const f = FORMATS[format];
	if (!f) {
		throw new Error(`VTF: unsupported image format ${format}`);
	}
	if (f.block) {
		return (
			Math.max(1, Math.ceil(width / 4)) *
			Math.max(1, Math.ceil(height / 4)) *
			f.block
		);
	}
	return width * height * (f.bpp ?? 4);
}

/** Faces of an image: 1, or a cube map's 6 (7 with the sphere map before 7.5). */
function faceCount(flags: number, minor: number): number {
	const envmap = hasBit(flags, 14); // TEXTUREFLAGS_ENVMAP, 0x4000
	if (!envmap) {
		return 1;
	}
	return minor >= 5 ? 6 : 7;
}

/** A 5:6:5 colour to 8 bits a channel (the high bits repeated into the low ones). */
function rgb565(c: number): [number, number, number] {
	const r = bitField(c, 11, 5);
	const g = bitField(c, 5, 6);
	const b = bitField(c, 0, 5);
	return [
		r * 8 + shiftDown(r, 2),
		g * 4 + shiftDown(g, 4),
		b * 8 + shiftDown(b, 2),
	];
}

/** The 4 colours of a DXT colour block; `alphaBit` is DXT1's 3-colour + transparent mode. */
function blockColours(c0: number, c1: number, alphaBit: boolean): number[][] {
	const a = rgb565(c0);
	const b = rgb565(c1);
	const mix = (p: number, q: number, wp: number, wq: number, d: number) =>
		[0, 1, 2].map((i) =>
			Math.round(((a[i] ?? 0) * p * wp + (b[i] ?? 0) * q * wq) / d)
		);
	if (c0 > c1 || !alphaBit) {
		return [
			[...a, 255],
			[...b, 255],
			[...mix(1, 1, 2, 1, 3), 255],
			[...mix(1, 1, 1, 2, 3), 255],
		];
	}
	return [
		[...a, 255],
		[...b, 255],
		[...mix(1, 1, 1, 1, 2), 255],
		[0, 0, 0, 0],
	];
}

function decodeDxt(
	data: Uint8Array,
	width: number,
	height: number,
	block: 8 | 16,
	kind: string
): Rgba {
	const out = blank(width, height);
	const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
	const bw = Math.max(1, Math.ceil(width / 4));
	const bh = Math.max(1, Math.ceil(height / 4));
	for (let by = 0; by < bh; by += 1) {
		for (let bx = 0; bx < bw; bx += 1) {
			const at = (by * bw + bx) * block;
			const colourAt = block === 16 ? at + 8 : at;
			const colours = blockColours(
				view.getUint16(colourAt, true),
				view.getUint16(colourAt + 2, true),
				block === 8
			);
			const bits = view.getUint32(colourAt + 4, true);
			const alpha = new Array<number>(16).fill(255);
			if (kind === "DXT3") {
				for (let i = 0; i < 16; i += 1) {
					const nibble = bitField(
						data[at + shiftDown(i, 1)] ?? 0,
						(i % 2) * 4,
						4
					);
					alpha[i] = nibble * 17;
				}
			} else if (kind === "DXT5") {
				const a0 = data[at] ?? 0;
				const a1 = data[at + 1] ?? 0;
				const table = [a0, a1];
				for (let i = 1; i <= (a0 > a1 ? 6 : 4); i += 1) {
					const steps = a0 > a1 ? 7 : 5;
					table.push(Math.round(((steps - i) * a0 + i * a1) / steps));
				}
				if (a0 <= a1) {
					table.push(0, 255);
				}
				// 16 indices of 3 bits in 6 bytes, little endian.
				let index = 0n;
				for (let i = 0; i < 6; i += 1) {
					index += BigInt(data[at + 2 + i] ?? 0) * 256n ** BigInt(i);
				}
				for (let i = 0; i < 16; i += 1) {
					alpha[i] = table[Number((index / 8n ** BigInt(i)) % 8n)] ?? 255;
				}
			}
			for (let i = 0; i < 16; i += 1) {
				const x = bx * 4 + (i % 4);
				const y = by * 4 + shiftDown(i, 2);
				if (x >= width || y >= height) {
					continue;
				}
				const c = colours[bitField(bits, 2 * i, 2)] ?? [0, 0, 0, 255];
				const d = (y * width + x) * 4;
				out.data[d] = c[0] ?? 0;
				out.data[d + 1] = c[1] ?? 0;
				out.data[d + 2] = c[2] ?? 0;
				out.data[d + 3] = kind.startsWith("DXT1")
					? (c[3] ?? 255)
					: (alpha[i] ?? 255);
			}
		}
	}
	return out;
}

/** Channel order of each plain format: where R, G, B and A sit in a pixel (-1: none). */
const ORDER: Record<string, [number, number, number, number]> = {
	ABGR8888: [3, 2, 1, 0],
	ARGB8888: [1, 2, 3, 0],
	BGR888: [2, 1, 0, -1],
	BGRA8888: [2, 1, 0, 3],
	BGRX8888: [2, 1, 0, -1],
	RGB888: [0, 1, 2, -1],
	RGBA8888: [0, 1, 2, 3],
};

function decodePlain(
	data: Uint8Array,
	width: number,
	height: number,
	bpp: number,
	kind: string
): Rgba {
	const order = ORDER[kind];
	if (!order) {
		throw new Error(`VTF: unsupported image format ${kind}`);
	}
	const out = blank(width, height);
	for (let p = 0; p < width * height; p += 1) {
		const s = p * bpp;
		for (let c = 0; c < 4; c += 1) {
			const from = order[c] ?? -1;
			out.data[p * 4 + c] = from === -1 ? 255 : (data[s + from] ?? 0);
		}
	}
	return out;
}

/** The largest mipmap of frame 0, face 0. */
export function decodeVtf(bytes: Uint8Array): Rgba {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (bytes.length < 64 || view.getUint32(0, true) !== VTF_SIGNATURE) {
		throw new Error("not a VTF file");
	}
	const minor = view.getUint32(8, true);
	const headerSize = view.getUint32(12, true);
	const width = view.getUint16(16, true);
	const height = view.getUint16(18, true);
	const flags = view.getUint32(20, true);
	const frames = Math.max(1, view.getUint16(24, true));
	const format = view.getInt32(52, true);
	const mipCount = bytes[56] ?? 1;
	const lowFormat = view.getInt32(57, true);
	const lowWidth = bytes[61] ?? 0;
	const lowHeight = bytes[62] ?? 0;
	const depth = minor >= 2 ? Math.max(1, view.getUint16(63, true)) : 1;
	const faces = faceCount(flags, minor);

	let start = -1;
	if (minor >= 3) {
		const resources = view.getUint32(68, true);
		for (let i = 0; i < resources; i += 1) {
			const at = 80 + i * 8;
			if (
				(bytes[at] ?? 0) === RESOURCE_HIGH_RES &&
				(bytes[at + 1] ?? 0) === 0 &&
				(bytes[at + 2] ?? 0) === 0
			) {
				start = view.getUint32(at + 4, true);
			}
		}
	} else {
		const low =
			lowFormat === -1 || lowWidth === 0
				? 0
				: imageBytes(lowFormat, lowWidth, lowHeight);
		start = headerSize + low;
	}
	if (start < 0) {
		throw new Error("VTF: no high resolution image");
	}
	// Mipmaps are stored smallest first; the full size one is last.
	let offset = start;
	for (let mip = mipCount - 1; mip >= 1; mip -= 1) {
		const w = Math.max(1, shiftDown(width, mip));
		const h = Math.max(1, shiftDown(height, mip));
		offset +=
			imageBytes(format, w, h) *
			frames *
			faces *
			Math.max(1, shiftDown(depth, mip));
	}
	const size = imageBytes(format, width, height);
	if (offset + size > bytes.length) {
		throw new Error("VTF: image data cut short");
	}
	const data = bytes.subarray(offset, offset + size);
	const f = FORMATS[format];
	if (f?.block) {
		return decodeDxt(data, width, height, f.block, f.name);
	}
	return decodePlain(data, width, height, f?.bpp ?? 4, f?.name ?? "");
}
