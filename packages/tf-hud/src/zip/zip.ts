// A small ZIP writer and reader (PKWARE APPNOTE 6.3, no ZIP64): what a HUD
// download needs, without pulling a dependency in. Entries are deflated
// when that makes them smaller and stored otherwise; names are UTF-8.

import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

const LOCAL_SIGNATURE = 0x04_03_4b_50;
const CENTRAL_SIGNATURE = 0x02_01_4b_50;
const END_SIGNATURE = 0x06_05_4b_50;
const LOCAL_HEADER_BYTES = 30;
const CENTRAL_HEADER_BYTES = 46;
const END_BYTES = 22;
const VERSION = 20;
const UTF8_FLAG = 0x08_00;
const STORED = 0;
const DEFLATED = 8;
/**
 * 1 Jan 2026, 00:00, in MS-DOS date format (years since 1980 from bit 9,
 * month from bit 5, day): builds of one layout are byte identical.
 */
const DOS_DATE = (2026 - 1980) * 512 + 1 * 32 + 1;
const DOS_TIME = 0;
const MAX_ENTRIES = 0xff_ff;
const MAX_BYTES = 0xff_ff_ff_ff;

export interface ZipEntry {
	data: Uint8Array;
	/** Forward slashes, no leading slash. */
	path: string;
}

interface Packed {
	crc: number;
	data: Uint8Array;
	method: number;
	name: Uint8Array;
	offset: number;
	size: number;
}

function pack(entry: ZipEntry, offset: number): Packed {
	const deflated = deflateRawSync(entry.data, { level: 9 });
	const useDeflate = deflated.length < entry.data.length;
	return {
		crc: crc32(entry.data),
		data: useDeflate ? new Uint8Array(deflated) : entry.data,
		method: useDeflate ? DEFLATED : STORED,
		name: new TextEncoder().encode(entry.path),
		offset,
		size: entry.data.length,
	};
}

function header(packed: Packed, central: boolean): Uint8Array {
	const length =
		(central ? CENTRAL_HEADER_BYTES : LOCAL_HEADER_BYTES) + packed.name.length;
	const bytes = new Uint8Array(length);
	const view = new DataView(bytes.buffer);
	let at = 0;
	const u16 = (value: number) => {
		view.setUint16(at, value, true);
		at += 2;
	};
	const u32 = (value: number) => {
		view.setUint32(at, value, true);
		at += 4;
	};
	u32(central ? CENTRAL_SIGNATURE : LOCAL_SIGNATURE);
	if (central) {
		u16(VERSION);
	}
	u16(VERSION);
	u16(UTF8_FLAG);
	u16(packed.method);
	u16(DOS_TIME);
	u16(DOS_DATE);
	u32(packed.crc);
	u32(packed.data.length);
	u32(packed.size);
	u16(packed.name.length);
	u16(0); // extra field
	if (central) {
		u16(0); // comment
		u16(0); // disk
		u16(0); // internal attributes
		u32(0); // external attributes
		u32(packed.offset);
	}
	bytes.set(packed.name, at);
	return bytes;
}

function concat(chunks: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
	const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
	const out = new Uint8Array(total);
	let at = 0;
	for (const chunk of chunks) {
		out.set(chunk, at);
		at += chunk.length;
	}
	return out;
}

export function writeZip(
	entries: readonly ZipEntry[]
): Uint8Array<ArrayBuffer> {
	if (entries.length > MAX_ENTRIES) {
		throw new Error(`A zip without ZIP64 holds at most ${MAX_ENTRIES} files`);
	}
	const chunks: Uint8Array[] = [];
	const packed: Packed[] = [];
	let offset = 0;
	for (const entry of entries) {
		const item = pack(entry, offset);
		const local = header(item, false);
		chunks.push(local, item.data);
		packed.push(item);
		offset += local.length + item.data.length;
	}
	const centralStart = offset;
	for (const item of packed) {
		const central = header(item, true);
		chunks.push(central);
		offset += central.length;
	}
	if (offset > MAX_BYTES) {
		throw new Error("A zip without ZIP64 holds at most 4 GB");
	}
	const end = new DataView(new ArrayBuffer(END_BYTES));
	end.setUint32(0, END_SIGNATURE, true);
	end.setUint16(8, packed.length, true);
	end.setUint16(10, packed.length, true);
	end.setUint32(12, offset - centralStart, true);
	end.setUint32(16, centralStart, true);
	chunks.push(new Uint8Array(end.buffer));
	return concat(chunks);
}

/** Reads a zip written by writeZip or a common tool; checks every CRC. */
export function readZip(bytes: Uint8Array): Map<string, Uint8Array> {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const endAt = bytes.length - END_BYTES;
	if (endAt < 0 || view.getUint32(endAt, true) !== END_SIGNATURE) {
		throw new Error("Not a zip file, or it has a comment (not supported)");
	}
	const count = view.getUint16(endAt + 10, true);
	let at = view.getUint32(endAt + 16, true);
	const files = new Map<string, Uint8Array>();
	for (let index = 0; index < count; index += 1) {
		if (view.getUint32(at, true) !== CENTRAL_SIGNATURE) {
			throw new Error("Broken zip directory");
		}
		const method = view.getUint16(at + 10, true);
		if (method !== STORED && method !== DEFLATED) {
			throw new Error(`Unsupported zip compression method ${method}`);
		}
		const crc = view.getUint32(at + 16, true);
		const packedSize = view.getUint32(at + 20, true);
		const nameLength = view.getUint16(at + 28, true);
		const skip =
			nameLength +
			view.getUint16(at + 30, true) +
			view.getUint16(at + 32, true);
		const local = view.getUint32(at + 42, true);
		const name = new TextDecoder().decode(
			bytes.subarray(
				at + CENTRAL_HEADER_BYTES,
				at + CENTRAL_HEADER_BYTES + nameLength
			)
		);
		const dataAt =
			local +
			LOCAL_HEADER_BYTES +
			view.getUint16(local + 26, true) +
			view.getUint16(local + 28, true);
		const packedData = bytes.subarray(dataAt, dataAt + packedSize);
		const data =
			method === DEFLATED
				? new Uint8Array(inflateRawSync(packedData))
				: packedData.slice();
		if (crc32(data) !== crc) {
			throw new Error(`CRC mismatch in ${name}`);
		}
		files.set(name, data);
		at += CENTRAL_HEADER_BYTES + skip;
	}
	return files;
}
