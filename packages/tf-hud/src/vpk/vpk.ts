// Reads Valve VPK archives (version 1 and 2), the way GCFScape does: the
// _dir.vpk holds a tree of extension, folder and file name, each entry points
// at bytes in a numbered archive (or in the dir file itself, index 0x7fff).
// A TypeScript port of the reader in tools/tf-assets/vpk.py.

import { closeSync, openSync, readFileSync, readSync } from "node:fs";

const VPK_SIGNATURE = 0x55_aa_12_34;
const DIR_ARCHIVE_INDEX = 0x7f_ff;
const HEADER_V1_BYTES = 12;
const HEADER_V2_BYTES = 28;
const ENTRY_TERMINATOR = 0xff_ff;

export interface VpkEntry {
	archiveIndex: number;
	length: number;
	offset: number;
	preload: Uint8Array;
}

export interface VpkArchive {
	/** Every file path in the archive, lower case, forward slashes. */
	paths: () => string[];
	/** The bytes of one file, or undefined when the archive lacks it. */
	read: (path: string) => Uint8Array | undefined;
}

class Cursor {
	readonly #view: DataView;
	readonly #bytes: Uint8Array;
	position: number;

	constructor(bytes: Uint8Array, position: number) {
		this.#bytes = bytes;
		this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		this.position = position;
	}

	cString(): string {
		const end = this.#bytes.indexOf(0, this.position);
		if (end === -1) {
			throw new Error("VPK tree ends inside a string");
		}
		const text = new TextDecoder().decode(
			this.#bytes.subarray(this.position, end)
		);
		this.position = end + 1;
		return text;
	}

	u16(): number {
		const value = this.#view.getUint16(this.position, true);
		this.position += 2;
		return value;
	}

	u32(): number {
		const value = this.#view.getUint32(this.position, true);
		this.position += 4;
		return value;
	}

	take(length: number): Uint8Array {
		const slice = this.#bytes.slice(this.position, this.position + length);
		this.position += length;
		return slice;
	}
}

/** Joins a VPK folder, name and extension; a folder of " " means the root. */
function entryPath(folder: string, name: string, extension: string): string {
	const dir = folder.trim();
	const file = extension.trim() ? `${name}.${extension}` : name;
	return (dir ? `${dir}/${file}` : file).toLowerCase();
}

/** Parses the directory tree of a _dir.vpk into a path to entry map. */
export function parseVpkTree(bytes: Uint8Array): {
	dataStart: number;
	entries: Map<string, VpkEntry>;
} {
	const cursor = new Cursor(bytes, 0);
	if (cursor.u32() !== VPK_SIGNATURE) {
		throw new Error("Not a VPK directory file");
	}
	const version = cursor.u32();
	const treeLength = cursor.u32();
	if (version !== 1 && version !== 2) {
		throw new Error(`Unsupported VPK version ${version}`);
	}
	cursor.position = version === 2 ? HEADER_V2_BYTES : HEADER_V1_BYTES;
	const dataStart = cursor.position + treeLength;
	const entries = new Map<string, VpkEntry>();
	for (
		let extension = cursor.cString();
		extension;
		extension = cursor.cString()
	) {
		for (let folder = cursor.cString(); folder; folder = cursor.cString()) {
			for (let name = cursor.cString(); name; name = cursor.cString()) {
				cursor.u32(); // CRC, not checked here
				const preloadLength = cursor.u16();
				const archiveIndex = cursor.u16();
				const offset = cursor.u32();
				const length = cursor.u32();
				if (cursor.u16() !== ENTRY_TERMINATOR) {
					throw new Error(`Bad VPK entry terminator at ${name}`);
				}
				const preload = cursor.take(preloadLength);
				entries.set(entryPath(folder, name, extension), {
					archiveIndex,
					length,
					offset,
					preload,
				});
			}
		}
	}
	return { dataStart, entries };
}

function readRange(file: string, offset: number, length: number): Uint8Array {
	const out = new Uint8Array(length);
	const handle = openSync(file, "r");
	try {
		let done = 0;
		while (done < length) {
			const got = readSync(handle, out, done, length - done, offset + done);
			if (got === 0) {
				throw new Error(`${file} ends before byte ${offset + length}`);
			}
			done += got;
		}
	} finally {
		closeSync(handle);
	}
	return out;
}

/** Opens a VPK by the path of its _dir.vpk file. */
export function openVpk(dirPath: string): VpkArchive {
	if (!dirPath.endsWith("_dir.vpk")) {
		throw new Error(`Expected a _dir.vpk path, got ${dirPath}`);
	}
	const stem = dirPath.slice(0, -"_dir.vpk".length);
	const { dataStart, entries } = parseVpkTree(readFileSync(dirPath));

	function read(path: string): Uint8Array | undefined {
		const entry = entries.get(path.replaceAll("\\", "/").toLowerCase());
		if (!entry) {
			return;
		}
		if (entry.length === 0) {
			return entry.preload;
		}
		const inDir = entry.archiveIndex === DIR_ARCHIVE_INDEX;
		const file = inDir
			? dirPath
			: `${stem}_${String(entry.archiveIndex).padStart(3, "0")}.vpk`;
		const body = readRange(
			file,
			inDir ? dataStart + entry.offset : entry.offset,
			entry.length
		);
		const out = new Uint8Array(entry.preload.length + body.length);
		out.set(entry.preload, 0);
		out.set(body, entry.preload.length);
		return out;
	}

	return { paths: () => [...entries.keys()], read };
}
