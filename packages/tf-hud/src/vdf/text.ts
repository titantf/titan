// Game text files come as UTF-8 (with or without a byte order mark) or as
// UTF-16 LE with a mark, like the localisation files.

const UTF16_LE_MARK = [0xff, 0xfe] as const;
const UTF8_MARK = [0xef, 0xbb, 0xbf] as const;

function startsWith(bytes: Uint8Array, mark: readonly number[]): boolean {
	return mark.every((value, index) => bytes[index] === value);
}

export function decodeText(bytes: Uint8Array): string {
	if (startsWith(bytes, UTF16_LE_MARK)) {
		return new TextDecoder("utf-16le").decode(bytes.subarray(2));
	}
	if (startsWith(bytes, UTF8_MARK)) {
		return new TextDecoder().decode(bytes.subarray(UTF8_MARK.length));
	}
	return new TextDecoder().decode(bytes);
}
