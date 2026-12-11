// Splits Valve KeyValues text into tokens the way tier1 KeyValues does:
// quoted strings, unquoted words, braces, [conditions] and // line comments.
// Escape sequences are off by default, as for .res files: a backslash is a
// plain character there (paths like "replay\thumbnails" must survive).

export type Token =
	| { kind: "open"; line: number }
	| { kind: "close"; line: number }
	| { kind: "condition"; line: number; value: string }
	| { kind: "string"; line: number; quoted: boolean; value: string };

export interface TokenizeOptions {
	/** Turn \n, \t, \\ and \" into characters, like KeyValues with escapes on. */
	escapes?: boolean;
}

const ESCAPES: Record<string, string> = {
	'"': '"',
	"\\": "\\",
	n: "\n",
	t: "\t",
};

const WHITESPACE = /\s/u;

function isWordEnd(char: string): boolean {
	return WHITESPACE.test(char) || char === '"' || char === "{" || char === "}";
}

export class VdfSyntaxError extends Error {
	readonly line: number;

	constructor(message: string, line: number) {
		super(`${message} (line ${line})`);
		this.name = "VdfSyntaxError";
		this.line = line;
	}
}

/** Where the tokenizer is in the text. */
interface Scan {
	index: number;
	line: number;
	readonly text: string;
}

function readCondition(scan: Scan): Token {
	const end = scan.text.indexOf("]", scan.index);
	if (end === -1) {
		throw new VdfSyntaxError("Unclosed condition", scan.line);
	}
	const value = scan.text.slice(scan.index + 1, end);
	scan.index = end + 1;
	return { kind: "condition", line: scan.line, value };
}

function readQuoted(scan: Scan, escapes: boolean): Token {
	const { text } = scan;
	const start = scan.line;
	let value = "";
	scan.index += 1;
	while (scan.index < text.length && text.charAt(scan.index) !== '"') {
		const char = text.charAt(scan.index);
		const escaped =
			escapes && char === "\\"
				? ESCAPES[text.charAt(scan.index + 1)]
				: undefined;
		if (escaped === undefined) {
			value += char;
			scan.index += 1;
			scan.line += char === "\n" ? 1 : 0;
		} else {
			value += escaped;
			scan.index += 2;
		}
	}
	if (scan.index >= text.length) {
		throw new VdfSyntaxError("Unclosed string", start);
	}
	scan.index += 1;
	return { kind: "string", line: start, quoted: true, value };
}

function readWord(scan: Scan): Token {
	const start = scan.index;
	while (
		scan.index < scan.text.length &&
		!isWordEnd(scan.text.charAt(scan.index))
	) {
		scan.index += 1;
	}
	return {
		kind: "string",
		line: scan.line,
		quoted: false,
		value: scan.text.slice(start, scan.index),
	};
}

/** Steps over a newline, other whitespace or a // comment; false when none is next. */
function skipBlank(scan: Scan): boolean {
	const char = scan.text.charAt(scan.index);
	if (char === "/" && scan.text.charAt(scan.index + 1) === "/") {
		const end = scan.text.indexOf("\n", scan.index);
		scan.index = end === -1 ? scan.text.length : end;
		return true;
	}
	if (!WHITESPACE.test(char)) {
		return false;
	}
	scan.line += char === "\n" ? 1 : 0;
	scan.index += 1;
	return true;
}

function readToken(scan: Scan, escapes: boolean): Token {
	const char = scan.text.charAt(scan.index);
	if (char === "{" || char === "}") {
		scan.index += 1;
		return { kind: char === "{" ? "open" : "close", line: scan.line };
	}
	if (char === "[") {
		return readCondition(scan);
	}
	if (char === '"') {
		return readQuoted(scan, escapes);
	}
	return readWord(scan);
}

export function tokenize(text: string, options: TokenizeOptions = {}): Token[] {
	const scan: Scan = { index: 0, line: 1, text };
	const escapes = options.escapes ?? false;
	const tokens: Token[] = [];
	while (scan.index < text.length) {
		if (!skipBlank(scan)) {
			tokens.push(readToken(scan, escapes));
		}
	}
	return tokens;
}
