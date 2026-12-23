// KeyValues, the text format of TF2's popfiles (#919): `Key Value` pairs and
// `Key { ... }` blocks of quoted or bare words, `//` comments, `#base` lines
// and `[$WIN32]` style conditions (dropped: a popfile has no use for them).
// Keys keep the case they were written in; popfiles match them in any case.

export interface KvNode {
	key: string;
	value: string | KvNode[];
}

export interface KvFile {
	/** Files named by `#base` lines, in order. */
	bases: string[];
	nodes: KvNode[];
}

export type KvResult =
	| { file: KvFile; ok: true }
	| { error: string; ok: false };

interface Token {
	kind: "close" | "open" | "word";
	line: number;
	text: string;
}

const BARE_END = /[\s{}"]/;
const BASE_DIRECTIVE = /^#(?:base|include)$/i;
const CONDITION = /^\[.*\]$/;
const BARE_SAFE = /^[\w.\-+]+$/;

/** One bare word from `at`: up to white space, a brace, a quote or a comment. */
function bareWord(text: string, at: number): string {
	let end = at;
	while (
		end < text.length &&
		!BARE_END.test(text.charAt(end)) &&
		!text.startsWith("//", end)
	) {
		end += 1;
	}
	return text.slice(at, end);
}

/** Where a `//` comment from `at` ends (its line break stays). */
function commentEnd(text: string, at: number): number {
	const end = text.indexOf("\n", at);
	return end === -1 ? text.length : end;
}

/**
 * One token from `at` (null for a dropped condition), and where the next
 * read starts; an error for a quote that is never closed.
 */
function readToken(
	text: string,
	at: number,
	line: number
): { end: number; token: Token | null } | string {
	const c = text.charAt(at);
	if (c === "{") {
		return { end: at + 1, token: { kind: "open", line, text: c } };
	}
	if (c === "}") {
		return { end: at + 1, token: { kind: "close", line, text: c } };
	}
	if (c === '"') {
		const end = text.indexOf('"', at + 1);
		if (end === -1) {
			return `Line ${line}: a quote is never closed`;
		}
		const quoted = text.slice(at + 1, end);
		return { end: end + 1, token: { kind: "word", line, text: quoted } };
	}
	const bare = bareWord(text, at);
	const token: Token | null = CONDITION.test(bare)
		? null
		: { kind: "word", line, text: bare };
	return { end: at + bare.length, token };
}

/** The text's tokens; a quoted word runs to the next quote. */
function tokenize(text: string): Token[] | string {
	const tokens: Token[] = [];
	let line = 1;
	let at = 0;
	while (at < text.length) {
		const c = text.charAt(at);
		if (c.trim() === "") {
			line += c === "\n" ? 1 : 0;
			at += 1;
		} else if (text.startsWith("//", at)) {
			at = commentEnd(text, at);
		} else {
			const read = readToken(text, at, line);
			if (typeof read === "string") {
				return read;
			}
			if (read.token) {
				tokens.push(read.token);
			}
			line += text.slice(at, read.end).split("\n").length - 1;
			at = read.end;
		}
	}
	return tokens;
}

interface ParseState {
	bases: string[];
	pending: Token | null;
	root: KvNode[];
	stack: KvNode[][];
}

const noValue = (token: Token) =>
	`Line ${token.line}: "${token.text}" has no value`;

/** Takes a brace; answers an error, or null when it fits. */
function brace(state: ParseState, token: Token): string | null {
	const top = state.stack.at(-1) ?? state.root;
	if (token.kind === "open") {
		if (!state.pending) {
			return `Line ${token.line}: a block has no name`;
		}
		const children: KvNode[] = [];
		top.push({ key: state.pending.text, value: children });
		state.stack.push(children);
		state.pending = null;
		return null;
	}
	if (state.pending) {
		return noValue(state.pending);
	}
	if (state.stack.length === 1) {
		return `Line ${token.line}: } closes nothing`;
	}
	state.stack.pop();
	return null;
}

/** Takes a word as a key, or as the value of the key before it. */
function word(state: ParseState, token: Token): void {
	if (state.pending) {
		const top = state.stack.at(-1) ?? state.root;
		top.push({ key: state.pending.text, value: token.text });
		state.pending = null;
	} else {
		state.pending = token;
	}
}

/** Reads KeyValues text, or says on which line it goes wrong. */
export function parseKv(text: string): KvResult {
	const tokens = tokenize(text);
	if (typeof tokens === "string") {
		return { error: tokens, ok: false };
	}
	const root: KvNode[] = [];
	const state: ParseState = { bases: [], pending: null, root, stack: [root] };
	for (let i = 0; i < tokens.length; i += 1) {
		const token = tokens[i] as Token;
		const next = tokens[i + 1];
		const directive =
			token.kind === "word" &&
			!state.pending &&
			BASE_DIRECTIVE.test(token.text) &&
			next?.kind === "word";
		if (directive && next) {
			state.bases.push(next.text);
			i += 1;
		} else if (token.kind === "word") {
			word(state, token);
		} else {
			const error = brace(state, token);
			if (error) {
				return { error, ok: false };
			}
		}
	}
	if (state.pending) {
		return { error: noValue(state.pending), ok: false };
	}
	if (state.stack.length > 1) {
		return { error: "A block is never closed with }", ok: false };
	}
	return { file: { bases: state.bases, nodes: root }, ok: true };
}

/** A word as written: bare when that reads the same, quoted otherwise. */
export function kvWord(text: string): string {
	return BARE_SAFE.test(text) ? text : `"${text.replaceAll('"', "'")}"`;
}

/** Nodes as KeyValues text, one tab per level. */
export function writeKv(nodes: readonly KvNode[], depth = 0): string {
	const pad = "\t".repeat(depth);
	const lines: string[] = [];
	for (const node of nodes) {
		if (typeof node.value === "string") {
			lines.push(`${pad}${kvWord(node.key)} ${kvWord(node.value)}`);
		} else {
			lines.push(`${pad}${kvWord(node.key)}`, `${pad}{`);
			const inner = writeKv(node.value, depth + 1);
			if (inner) {
				lines.push(inner);
			}
			lines.push(`${pad}}`);
		}
	}
	return lines.join("\n");
}

/** A string pair. */
export const pair = (key: string, value: string): KvNode => ({ key, value });

/** A block. */
export const block = (key: string, value: KvNode[]): KvNode => ({
	key,
	value,
});

/** Whether a node's key is `key`, in any case. */
export const isKey = (node: KvNode, key: string): boolean =>
	node.key.toLowerCase() === key.toLowerCase();

/** A string value of a child, matched in any case. */
export function childText(nodes: readonly KvNode[], key: string): string {
	const found = nodes.find(
		(node) => isKey(node, key) && typeof node.value === "string"
	);
	return typeof found?.value === "string" ? found.value : "";
}
