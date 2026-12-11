/**
 * Reader for Valve KeyValues text (`items_game.txt`, `tf_english.txt`): nested
 * `"key" "value"` and `"key" { ... }` pairs with `//` line comments.
 *
 * A key that appears twice with a block value becomes one block holding the
 * keys of both, so no entry of a repeated section is lost. A key that appears
 * twice with a string value keeps the last one. Conditionals (`[$WIN32]`)
 * after a value are skipped.
 */

export interface KeyValues {
	[key: string]: KeyValues | string;
}

/** A byte order mark, kept by decoders at the start of `tf_english.txt`. */
const BYTE_ORDER_MARK = String.fromCharCode(0xfe_ff);
const WHITESPACE = new Set([" ", "\t", "\r", "\n", BYTE_ORDER_MARK]);
const BARE_END = new Set([...WHITESPACE, "{", "}", '"']);
const ESCAPES: Record<string, string> = { n: "\n", t: "\t" };

export function parseKeyValues(text: string): KeyValues {
	let at = 0;

	function skipBlank(): void {
		while (at < text.length) {
			const ch = text[at] as string;
			if (WHITESPACE.has(ch)) {
				at += 1;
			} else if (ch === "/" && text[at + 1] === "/") {
				const eol = text.indexOf("\n", at);
				at = eol === -1 ? text.length : eol;
			} else if (ch === "[") {
				const close = text.indexOf("]", at);
				at = close === -1 ? text.length : close + 1;
			} else {
				return;
			}
		}
	}

	function readToken(): string {
		if (text[at] !== '"') {
			const start = at;
			while (at < text.length && !BARE_END.has(text[at] as string)) {
				at += 1;
			}
			return text.slice(start, at);
		}
		at += 1;
		let out = "";
		while (at < text.length && text[at] !== '"') {
			if (text[at] === "\\" && at + 1 < text.length) {
				at += 1;
				const escaped = text[at] as string;
				out += ESCAPES[escaped] ?? escaped;
			} else {
				out += text[at];
			}
			at += 1;
		}
		if (at >= text.length) {
			throw new Error("KeyValues: unterminated string");
		}
		at += 1;
		return out;
	}

	function readBlock(top: boolean): KeyValues {
		const block: KeyValues = {};
		for (;;) {
			skipBlank();
			if (at >= text.length) {
				if (!top) {
					throw new Error("KeyValues: missing }");
				}
				return block;
			}
			if (text[at] === "}") {
				if (top) {
					throw new Error(`KeyValues: unexpected } at offset ${at}`);
				}
				at += 1;
				return block;
			}
			const key = readToken();
			skipBlank();
			if (text[at] === "{") {
				at += 1;
				const value = readBlock(false);
				const before = block[key];
				block[key] =
					typeof before === "object" ? mergeKeyValues(before, value) : value;
			} else {
				block[key] = readToken();
			}
		}
	}

	return readBlock(true);
}

/** Both blocks as one, block values merged key by key, `over` winning. */
export function mergeKeyValues(base: KeyValues, over: KeyValues): KeyValues {
	const out: KeyValues = { ...base };
	for (const [key, value] of Object.entries(over)) {
		const before = out[key];
		out[key] =
			typeof before === "object" && typeof value === "object"
				? mergeKeyValues(before, value)
				: value;
	}
	return out;
}

/** The block under `key`, or an empty one when it is missing or a string. */
export function kvBlock(parent: KeyValues, key: string): KeyValues {
	const value = parent[key];
	return typeof value === "object" ? value : {};
}

/** The string under `key`, or `undefined` when it is missing or a block. */
export function kvString(parent: KeyValues, key: string): string | undefined {
	const value = parent[key];
	return typeof value === "object" ? undefined : value;
}
