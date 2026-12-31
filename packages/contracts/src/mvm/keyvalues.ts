// KeyValues, the text format of TF2's popfiles (#919): `Key Value` pairs and
// `Key { ... }` blocks of quoted or bare words, `//` comments, `#base` lines
// and `[$SIGSEGV]` style conditions. Comments and conditions stay with the key
// they belong to, so a file written back still has them. Keys keep the case
// they were written in; popfiles match them in any case.

/** The `//` comments of a key, each without its slashes. */
export interface KvNote {
	/** On lines of their own before it. */
	above?: string[];
	/** After it, on the same line. */
	beside?: string;
	/** After the bracket that closes the block. */
	closed?: string;
	/** On lines of their own before that bracket. */
	end?: string[];
}

export interface KvNode {
	key: string;
	note?: KvNote;
	value: string | KvNode[];
	/** The condition after it, brackets included: only some games read the key. */
	when?: string;
}

export interface KvFile {
	/** Files named by `#base` lines, in order. */
	bases: string[];
	/** The comments before the last `#base` line. */
	head: string[];
	/** What was put right to read the file, line by line. */
	mended: string[];
	nodes: KvNode[];
	/** The comments after the last block. */
	tail: string[];
}

export type KvResult =
	{ file: KvFile; ok: true } | { error: string; ok: false };

interface Token {
	/** The line it ends on: a quoted word can run over several. */
	end: number;
	kind: "close" | "comment" | "open" | "when" | "word";
	line: number;
	text: string;
}

const BARE_END = /[\s{}"]/;
const BASE_DIRECTIVE = /^#(?:base|include)$/i;
const CONDITION = /^\[[^\s{}"]*\]$/;
const BARE_SAFE = /^[\w.\-+]+$/;
const LINE_BREAKS = /[\r\n]+/g;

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

type Read = Pick<Token, "kind" | "text"> & { to: number };

/**
 * One token from `at`, and where the next read starts; an error for a quote
 * that is never closed.
 */
function readToken(text: string, at: number, line: number): Read | string {
	const c = text.charAt(at);
	if (c === "{") {
		return { kind: "open", text: c, to: at + 1 };
	}
	if (c === "}") {
		return { kind: "close", text: c, to: at + 1 };
	}
	if (text.startsWith("//", at)) {
		const to = commentEnd(text, at);
		return { kind: "comment", text: text.slice(at + 2, to).trimEnd(), to };
	}
	if (c === '"') {
		const end = text.indexOf('"', at + 1);
		return end === -1
			? `Line ${line}: a quote is never closed`
			: { kind: "word", text: text.slice(at + 1, end), to: end + 1 };
	}
	const bare = bareWord(text, at);
	const kind = CONDITION.test(bare) ? "when" : "word";
	return { kind, text: bare, to: at + bare.length };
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
		} else {
			const read = readToken(text, at, line);
			if (typeof read === "string") {
				return read;
			}
			const end = line + text.slice(at, read.to).split("\n").length - 1;
			tokens.push({ end, kind: read.kind, line, text: read.text });
			line = end;
			at = read.to;
		}
	}
	return tokens;
}

/** A key whose value has not come yet, with what stood after it. */
interface Pending {
	said: string[];
	token: Token;
	when?: string;
}

interface OpenBlock {
	children: KvNode[];
	line: number;
	/** Null for the file itself. */
	node: KvNode | null;
}

interface ParseState {
	/** Comments on lines of their own, for the key that comes next. */
	above: string[];
	bases: string[];
	head: string[];
	/** What a comment on the same line is about. */
	last: { line: number; node: KvNode } | null;
	/** Whether to read what the game reads too, and say so in `mended`. */
	mend: boolean;
	mended: string[];
	pending: Pending | null;
	root: OpenBlock;
	stack: OpenBlock[];
	/** A bracket too many ended the file. */
	stopped: boolean;
}

const noValue = (token: Token) =>
	`Line ${token.line}: "${token.text}" has no value`;

/** Adds the pending key with its value and its comments. */
function put(
	state: ParseState,
	{ said, token, when }: Pending,
	value: KvNode["value"]
): KvNode {
	const node: KvNode = { key: token.text, value };
	const [beside, ...more] = said;
	const above = [...state.above, ...more];
	if (above.length > 0) {
		node.note = { above };
	}
	if (beside !== undefined) {
		node.note = { ...node.note, beside };
	}
	if (when) {
		node.when = when;
	}
	state.above = [];
	state.pending = null;
	(state.stack.at(-1) ?? state.root).children.push(node);
	return node;
}

function open(state: ParseState, token: Token): string | null {
	if (!state.pending) {
		return `Line ${token.line}: a block has no name`;
	}
	const { line } = state.pending.token;
	const children: KvNode[] = [];
	const node = put(state, state.pending, children);
	state.stack.push({ children, line, node });
	state.last = null;
	return null;
}

/** Leaves out a key without a value, as the game does. */
function dropPending(state: ParseState): string | null {
	const { pending } = state;
	if (!pending) {
		return null;
	}
	const problem = noValue(pending.token);
	if (!state.mend) {
		return problem;
	}
	state.mended.push(`${problem}. The game skips it, so it is left out.`);
	state.above.push(...pending.said);
	state.pending = null;
	return null;
}

/** Ends the innermost block; the comments still waiting are its last lines. */
function endBlock(state: ParseState, line: number): void {
	const node = state.stack.pop()?.node;
	if (!node) {
		return;
	}
	if (state.above.length > 0) {
		node.note = { ...node.note, end: state.above };
		state.above = [];
	}
	state.last = { line, node };
}

function close(state: ParseState, token: Token): string | null {
	const error = dropPending(state);
	if (error) {
		return error;
	}
	if (state.stack.length > 1) {
		endBlock(state, token.line);
		return null;
	}
	const problem = `Line ${token.line}: } closes nothing`;
	if (!(state.mend && state.root.children.length > 0)) {
		return problem;
	}
	state.mended.push(
		`${problem}. The game stops reading there, so nothing after it is used.`
	);
	state.stopped = true;
	return null;
}

/** Takes a word as a key, or as the value of the key before it. */
function word(state: ParseState, token: Token): null {
	if (state.pending) {
		const node = put(state, state.pending, token.text);
		state.last = { line: token.end, node };
	} else {
		state.pending = { said: [], token };
	}
	return null;
}

/** Keeps a comment with the key it stands beside, else for the next one. */
function comment(state: ParseState, { line, text }: Token): null {
	const { last, pending } = state;
	if (pending) {
		pending.said.push(text);
		return null;
	}
	const side = Array.isArray(last?.node.value) ? "closed" : "beside";
	if (last?.line === line && last.node.note?.[side] === undefined) {
		last.node.note = { ...last.node.note, [side]: text };
	} else {
		state.above.push(text);
	}
	return null;
}

/** Keeps a condition with the key before it. */
function condition(state: ParseState, { text }: Token): null {
	const node = state.last?.node;
	if (state.pending) {
		state.pending.when = text;
	} else if (typeof node?.value === "string") {
		node.when ??= text;
	}
	return null;
}

/** Takes a token; answers an error, or null when it fits. */
const TAKE: Readonly<
	Record<Token["kind"], (state: ParseState, token: Token) => string | null>
> = { close, comment, open, when: condition, word };

/** Takes a `#base` line. */
function addBase(state: ParseState, name: string): void {
	state.bases.push(name);
	state.head.push(...state.above);
	state.above = [];
	state.last = null;
}

/** What is still open at the end of the file. */
function finish(state: ParseState, line: number): string | null {
	const error = dropPending(state);
	const missing = state.stack.length - 1;
	const inner = state.stack.at(-1);
	if (error || missing === 0) {
		return error;
	}
	if (!state.mend) {
		return "A block is never closed with }";
	}
	state.mended.push(
		`${missing === 1 ? "A } is" : `${missing} } are`} missing: the ${inner?.node?.key} block from line ${inner?.line} runs to the end of the file. The game closes it there, so this did too.`
	);
	while (state.stack.length > 1) {
		endBlock(state, line);
	}
	return null;
}

/**
 * Reads KeyValues text, or says on which line it goes wrong. With `mend` it
 * also reads what the game reads: a file whose last brackets are missing, a
 * bracket too many, or a key without a value.
 */
export function parseKv(text: string, { mend = false } = {}): KvResult {
	const tokens = tokenize(text);
	if (typeof tokens === "string") {
		return { error: tokens, ok: false };
	}
	const root: OpenBlock = { children: [], line: 1, node: null };
	const state: ParseState = {
		above: [],
		bases: [],
		head: [],
		last: null,
		mend,
		mended: [],
		pending: null,
		root,
		stack: [root],
		stopped: false,
	};
	for (let i = 0; i < tokens.length && !state.stopped; i += 1) {
		const token = tokens[i] as Token;
		const next = tokens[i + 1];
		const directive =
			token.kind === "word" &&
			!state.pending &&
			BASE_DIRECTIVE.test(token.text) &&
			next?.kind === "word";
		const error = directive ? null : TAKE[token.kind](state, token);
		if (error) {
			return { error, ok: false };
		}
		if (directive && next) {
			addBase(state, next.text);
			i += 1;
		}
	}
	const error = finish(state, tokens.at(-1)?.end ?? 1);
	if (error) {
		return { error, ok: false };
	}
	const { above: tail, bases, head, mended } = state;
	const { children: nodes } = root;
	return { file: { bases, head, mended, nodes, tail }, ok: true };
}

/** A word as written: bare when that reads the same, quoted otherwise. */
export function kvWord(text: string): string {
	return BARE_SAFE.test(text) ? text : `"${text.replaceAll('"', "'")}"`;
}

/** A comment as written. One line always: what follows a break is no comment. */
const commentText = (text: string) => `//${text.replace(LINE_BREAKS, " ")}`;

/** Comments on lines of their own. */
export const writeComments = (
	lines: readonly string[] = [],
	pad = ""
): string[] => lines.map((line) => `${pad}${commentText(line)}`);

const sameLine = (text: string | undefined) =>
	text === undefined ? "" : ` ${commentText(text)}`;

/** Nodes as KeyValues text, one tab per level. */
export function writeKv(nodes: readonly KvNode[], depth = 0): string {
	const pad = "\t".repeat(depth);
	const lines: string[] = [];
	for (const { key, note, value, when } of nodes) {
		const only = when && CONDITION.test(when) ? ` ${when}` : "";
		const after = `${only}${sameLine(note?.beside)}`;
		lines.push(...writeComments(note?.above, pad));
		if (typeof value === "string") {
			lines.push(`${pad}${kvWord(key)} ${kvWord(value)}${after}`);
		} else {
			lines.push(`${pad}${kvWord(key)}${after}`, `${pad}{`);
			const inner = writeKv(value, depth + 1);
			if (inner) {
				lines.push(inner);
			}
			lines.push(
				...writeComments(note?.end, `${pad}\t`),
				`${pad}}${sameLine(note?.closed)}`
			);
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
