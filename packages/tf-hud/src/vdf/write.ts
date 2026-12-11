// Writes a KvDocument as KeyValues text in the layout HUD files use: tabs,
// every token quoted, conditions after the value or after a block's key.

import type { KvDocument, KvPair } from "./model";

export interface WriteOptions {
	/** Write \n, \t, \\ and \" as escapes; the reader must then use escapes too. */
	escapes?: boolean;
	/** Line ending; the game reads either. */
	newline?: string;
}

const ESCAPED = /[\\"\n\t]/gu;
const ESCAPE_OF: Record<string, string> = {
	'"': '\\"',
	"\\": "\\\\",
	"\n": "\\n",
	"\t": "\\t",
};

function quote(text: string, escapes: boolean): string {
	if (escapes) {
		return `"${text.replace(ESCAPED, (char) => ESCAPE_OF[char] ?? char)}"`;
	}
	if (text.includes('"')) {
		throw new Error(
			`Cannot write ${JSON.stringify(text)} without escapes: KeyValues has no way to quote a quote`
		);
	}
	return `"${text}"`;
}

function writePairs(
	pairs: readonly KvPair[],
	depth: number,
	options: Required<WriteOptions>,
	out: string[]
): void {
	const indent = "\t".repeat(depth);
	for (const pair of pairs) {
		const key = quote(pair.key, options.escapes);
		const condition = pair.condition ? ` [${pair.condition}]` : "";
		const { value } = pair;
		if (typeof value === "string") {
			out.push(`${indent}${key}\t${quote(value, options.escapes)}${condition}`);
		} else {
			out.push(`${indent}${key}${condition}`, `${indent}{`);
			writePairs(value, depth + 1, options, out);
			out.push(`${indent}}`);
		}
	}
}

export function writeVdf(doc: KvDocument, options: WriteOptions = {}): string {
	const resolved: Required<WriteOptions> = {
		escapes: options.escapes ?? false,
		newline: options.newline ?? "\r\n",
	};
	const out: string[] = doc.directives.map(
		(directive) => `#${directive.kind} ${quote(directive.path, false)}`
	);
	if (out.length > 0 && doc.pairs.length > 0) {
		out.push("");
	}
	writePairs(doc.pairs, 0, resolved, out);
	return `${out.join(resolved.newline)}${resolved.newline}`;
}
