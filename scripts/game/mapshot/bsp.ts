/**
 * The parts of a Source BSP file the rig reads: the map version's CRC and the
 * files packed into the map (lump 40, a zip).
 *
 * The CRC is the engine's own map CRC (CRC_MapFile): CRC-32 over every lump
 * but the entity lump, in lump order. It changes when the map is rebuilt and
 * is what names the folder of a capture (`maps/<map>/<bsp-crc>/`), written as
 * 8 lowercase hex digits.
 */
import { crc32, inflateRawSync } from "node:zlib";

const BSP_IDENT = 0x50_53_42_56; // "VBSP" little endian
const HEADER_LUMPS = 64;
const LUMP_ENTITIES = 0;
const LUMP_PAKFILE = 40;

export interface Lump {
	length: number;
	offset: number;
}

/** The lump directory of a BSP file. */
export function readLumps(bsp: Uint8Array): Lump[] {
	const view = new DataView(bsp.buffer, bsp.byteOffset, bsp.byteLength);
	if (
		bsp.length < 8 + HEADER_LUMPS * 16 ||
		view.getUint32(0, true) !== BSP_IDENT
	) {
		throw new Error("not a Source BSP file (no VBSP header)");
	}
	const lumps: Lump[] = [];
	for (let i = 0; i < HEADER_LUMPS; i += 1) {
		const at = 8 + i * 16;
		const offset = view.getInt32(at, true);
		const length = view.getInt32(at + 4, true);
		if (offset < 0 || length < 0 || offset + length > bsp.length) {
			throw new Error(`BSP lump ${i} points outside the file`);
		}
		lumps.push({ length, offset });
	}
	return lumps;
}

/** The engine's map CRC, as 8 lowercase hex digits. */
export function bspCrc(bsp: Uint8Array): string {
	// zlib's CRC-32 continues from the previous lump's value.
	let crc = 0;
	readLumps(bsp).forEach((lump, i) => {
		if (i !== LUMP_ENTITIES) {
			crc = crc32(bsp.subarray(lump.offset, lump.offset + lump.length), crc);
		}
	});
	return crc.toString(16).padStart(8, "0");
}

const ZIP_END = 0x06_05_4b_50;
const ZIP_CENTRAL = 0x02_01_4b_50;
const ZIP_LOCAL = 0x04_03_4b_50;
const ZIP_STORED = 0;
const ZIP_DEFLATED = 8;

/** Files of a zip archive, by lowercase forward-slash name. */
export function readZip(zip: Uint8Array): Map<string, () => Uint8Array> {
	const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
	let end = -1;
	for (
		let i = zip.length - 22;
		i >= Math.max(0, zip.length - 22 - 0xff_ff);
		i -= 1
	) {
		if (view.getUint32(i, true) === ZIP_END) {
			end = i;
			break;
		}
	}
	const files = new Map<string, () => Uint8Array>();
	if (end === -1) {
		return files;
	}
	const count = view.getUint16(end + 10, true);
	let at = view.getUint32(end + 16, true);
	const decoder = new TextDecoder();
	for (let n = 0; n < count && at + 46 <= zip.length; n += 1) {
		if (view.getUint32(at, true) !== ZIP_CENTRAL) {
			break;
		}
		const method = view.getUint16(at + 10, true);
		const packed = view.getUint32(at + 20, true);
		const nameLength = view.getUint16(at + 28, true);
		const extraLength = view.getUint16(at + 30, true);
		const commentLength = view.getUint16(at + 32, true);
		const local = view.getUint32(at + 42, true);
		const name = decoder
			.decode(zip.subarray(at + 46, at + 46 + nameLength))
			.replaceAll("\\", "/")
			.toLowerCase();
		files.set(name, () => {
			if (view.getUint32(local, true) !== ZIP_LOCAL) {
				throw new Error(`zip: bad local header for ${name}`);
			}
			const start =
				local +
				30 +
				view.getUint16(local + 26, true) +
				view.getUint16(local + 28, true);
			const data = zip.subarray(start, start + packed);
			if (method === ZIP_STORED) {
				return data;
			}
			if (method === ZIP_DEFLATED) {
				return new Uint8Array(inflateRawSync(data));
			}
			throw new Error(`zip: ${name} uses compression method ${method}`);
		});
		at += 46 + nameLength + extraLength + commentLength;
	}
	return files;
}

/** Files packed into the map (its pakfile lump). */
export function bspPakfile(bsp: Uint8Array): Map<string, () => Uint8Array> {
	const lump = readLumps(bsp)[LUMP_PAKFILE];
	if (!lump || lump.length === 0) {
		return new Map();
	}
	return readZip(bsp.subarray(lump.offset, lump.offset + lump.length));
}
