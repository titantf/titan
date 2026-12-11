// Reads what the compiler needs from an uploaded font: that it is a TrueType
// or OpenType file the game can load, and its family name. clientscheme.res
// names fonts by family (the Windows name table entry, name id 1), not by
// file name, so a wrong name silently falls back to another font in game.

const SFNT_TRUETYPE = 0x00_01_00_00;
const SFNT_APPLE_TRUE = 0x74_72_75_65; // "true"
const SFNT_OPENTYPE = 0x4f_54_54_4f; // "OTTO"
const TABLE_RECORD_BYTES = 16;
const NAME_RECORD_BYTES = 12;
const NAME_ID_FAMILY = 1;
const NAME_ID_SUBFAMILY = 2;
const PLATFORM_MAC = 1;
const PLATFORM_WINDOWS = 3;
const WINDOWS_ENGLISH_US = 0x04_09;

export type FontFormat = "otf" | "ttf";

export interface FontInfo {
	family: string;
	format: FontFormat;
	subfamily?: string;
}

export class FontFileError extends Error {
	constructor(message: string, options?: ErrorOptions) {
		super(message, options);
		this.name = "FontFileError";
	}
}

interface NameRecord {
	encoding: number;
	language: number;
	length: number;
	nameId: number;
	offset: number;
	platform: number;
}

function formatOf(signature: number): FontFormat {
	if (signature === SFNT_TRUETYPE || signature === SFNT_APPLE_TRUE) {
		return "ttf";
	}
	if (signature === SFNT_OPENTYPE) {
		return "otf";
	}
	throw new FontFileError(
		"Not a TrueType or OpenType font (.ttf or .otf); collections and web fonts are not supported"
	);
}

/**
 * The table directory must list at least one table and every table must lie
 * inside the file: a file that only starts like a font is refused here.
 */
function checkTables(view: DataView): void {
	const count = view.getUint16(4);
	if (count === 0) {
		throw new FontFileError("Font file lists no tables");
	}
	for (let index = 0; index < count; index += 1) {
		const at = 12 + index * TABLE_RECORD_BYTES;
		const end = view.getUint32(at + 8) + view.getUint32(at + 12);
		if (end > view.byteLength) {
			throw new FontFileError("Font file is cut short");
		}
	}
}

function findTable(
	view: DataView,
	tag: string
): { length: number; offset: number } {
	const count = view.getUint16(4);
	for (let index = 0; index < count; index += 1) {
		const at = 12 + index * TABLE_RECORD_BYTES;
		const name = String.fromCharCode(
			view.getUint8(at),
			view.getUint8(at + 1),
			view.getUint8(at + 2),
			view.getUint8(at + 3)
		);
		if (name === tag) {
			return {
				length: view.getUint32(at + 12),
				offset: view.getUint32(at + 8),
			};
		}
	}
	throw new FontFileError(`Font has no ${tag} table`);
}

function decodeName(bytes: Uint8Array, record: NameRecord): string {
	if (record.platform === PLATFORM_WINDOWS) {
		// UTF-16 big endian; an odd trailing byte is ignored.
		const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		const units = Array.from(
			{ length: Math.floor(bytes.length / 2) },
			(_, index) => view.getUint16(index * 2)
		);
		return String.fromCharCode(...units);
	}
	return new TextDecoder("latin1").decode(bytes);
}

/** Windows English first (what GDI matches on), then any Windows, then Mac. */
function rank(record: NameRecord): number {
	if (record.platform === PLATFORM_WINDOWS) {
		return record.language === WINDOWS_ENGLISH_US ? 0 : 1;
	}
	return record.platform === PLATFORM_MAC && record.encoding === 0 ? 2 : 3;
}

function readNames(bytes: Uint8Array, view: DataView): Map<number, string> {
	const table = findTable(view, "name");
	const count = view.getUint16(table.offset + 2);
	const storage = table.offset + view.getUint16(table.offset + 4);
	const records: NameRecord[] = [];
	for (let index = 0; index < count; index += 1) {
		const at = table.offset + 6 + index * NAME_RECORD_BYTES;
		records.push({
			encoding: view.getUint16(at + 2),
			language: view.getUint16(at + 4),
			length: view.getUint16(at + 8),
			nameId: view.getUint16(at + 6),
			offset: view.getUint16(at + 10),
			platform: view.getUint16(at),
		});
	}
	records.sort((a, b) => rank(a) - rank(b));
	const names = new Map<number, string>();
	for (const record of records) {
		if (names.has(record.nameId) || rank(record) > 2) {
			continue;
		}
		const start = storage + record.offset;
		if (start + record.length > bytes.length) {
			throw new FontFileError(
				"Font name table points past the end of the file"
			);
		}
		names.set(
			record.nameId,
			decodeName(bytes.subarray(start, start + record.length), record).trim()
		);
	}
	return names;
}

export function readFontInfo(bytes: Uint8Array): FontInfo {
	if (bytes.length < 12) {
		throw new FontFileError("Font file is too short");
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const format = formatOf(view.getUint32(0));
	let names: Map<number, string>;
	try {
		checkTables(view);
		names = readNames(bytes, view);
	} catch (error) {
		if (error instanceof RangeError) {
			throw new FontFileError("Font file is cut short", { cause: error });
		}
		throw error;
	}
	const family = names.get(NAME_ID_FAMILY);
	if (!family) {
		throw new FontFileError("Font has no family name");
	}
	if (family.includes('"')) {
		throw new FontFileError("Font family name holds a quote");
	}
	const subfamily = names.get(NAME_ID_SUBFAMILY);
	return subfamily ? { family, format, subfamily } : { family, format };
}
