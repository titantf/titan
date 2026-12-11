// A minimal sfnt file with just a name table, for the font reader and the
// compiler's upload path: enough for TF2's checks and ours, not a real font.

const PLATFORM_WINDOWS = 3;
const ENCODING_UNICODE_BMP = 1;
const ENGLISH_US = 0x04_09;
const TRUETYPE = 0x00_01_00_00;
const OPENTYPE = 0x4f_54_54_4f;
const TABLE_OFFSET = 12 + 16;

/** UTF-16 code units, which the Windows platform stores big endian. */
function utf16(text: string): number[] {
	return Array.from({ length: text.length }, (_, index) =>
		text.charCodeAt(index)
	);
}

export function fakeFont(
	family: string,
	subfamily = "Regular",
	format: "otf" | "ttf" = "ttf"
): Uint8Array<ArrayBuffer> {
	const strings = [utf16(family), utf16(subfamily)];
	// The name table is all 16 bit words: format, count, storage offset, then
	// six words per record, then the string storage.
	const words = [0, strings.length, 6 + strings.length * 12];
	let offset = 0;
	for (const [index, units] of strings.entries()) {
		const length = units.length * 2;
		words.push(
			PLATFORM_WINDOWS,
			ENCODING_UNICODE_BMP,
			ENGLISH_US,
			index + 1,
			length,
			offset
		);
		offset += length;
	}
	words.push(...strings.flat());
	const tableBytes = words.length * 2;
	const out = new Uint8Array(TABLE_OFFSET + tableBytes);
	const view = new DataView(out.buffer);
	view.setUint32(0, format === "otf" ? OPENTYPE : TRUETYPE);
	view.setUint16(4, 1);
	out.set([0x6e, 0x61, 0x6d, 0x65], 12); // "name"
	view.setUint32(20, TABLE_OFFSET);
	view.setUint32(24, tableBytes);
	for (const [index, word] of words.entries()) {
		view.setUint16(TABLE_OFFSET + index * 2, word);
	}
	return out;
}
