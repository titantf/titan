// Parses KeyValues text into a KvDocument. Accepts what the game accepts:
// #base and #include lines before the root, several roots, quoted or bare
// tokens, a [condition] after a value or between a key and its block.

import type { KvDirective, KvDocument, KvPair } from "./model";
import type { Token, TokenizeOptions } from "./tokens";
import { tokenize, VdfSyntaxError } from "./tokens";

const DIRECTIVES: Record<string, KvDirective["kind"]> = {
	"#base": "base",
	"#include": "include",
};

class Reader {
	readonly #tokens: Token[];
	#index = 0;

	constructor(tokens: Token[]) {
		this.#tokens = tokens;
	}

	peek(): Token | undefined {
		return this.#tokens[this.#index];
	}

	next(): Token | undefined {
		const token = this.#tokens[this.#index];
		this.#index += 1;
		return token;
	}

	lastLine(): number {
		return this.#tokens.at(-1)?.line ?? 1;
	}
}

function takeCondition(reader: Reader): string | undefined {
	const token = reader.peek();
	if (token?.kind !== "condition") {
		return;
	}
	reader.next();
	return token.value;
}

/** Reads the pairs of one block, up to and including its closing brace. */
function readPairs(reader: Reader): KvPair[] {
	const pairs: KvPair[] = [];
	for (let token = reader.next(); token; token = reader.next()) {
		if (token.kind === "close") {
			return pairs;
		}
		if (token.kind !== "string") {
			throw new VdfSyntaxError(`Expected a key, got ${token.kind}`, token.line);
		}
		pairs.push(readPair(reader, token.value, token.line));
	}
	throw new VdfSyntaxError("Missing }", reader.lastLine());
}

function readPair(reader: Reader, key: string, line: number): KvPair {
	const keyCondition = takeCondition(reader);
	const token = reader.next();
	if (!token) {
		throw new VdfSyntaxError(`Key "${key}" has no value`, line);
	}
	if (token.kind === "open") {
		const pair: KvPair = { key, value: readPairs(reader) };
		const condition = keyCondition ?? takeCondition(reader);
		return condition ? { condition, ...pair } : pair;
	}
	if (token.kind !== "string") {
		throw new VdfSyntaxError(`Key "${key}" has no value`, token.line);
	}
	const condition = keyCondition ?? takeCondition(reader);
	return condition
		? { condition, key, value: token.value }
		: { key, value: token.value };
}

export function parseVdf(
	text: string,
	options: TokenizeOptions = {}
): KvDocument {
	const reader = new Reader(tokenize(text, options));
	const directives: KvDirective[] = [];
	const pairs: KvPair[] = [];
	for (let token = reader.next(); token; token = reader.next()) {
		if (token.kind !== "string") {
			throw new VdfSyntaxError(`Expected a key, got ${token.kind}`, token.line);
		}
		const kind = token.quoted
			? undefined
			: DIRECTIVES[token.value.toLowerCase()];
		if (!kind) {
			pairs.push(readPair(reader, token.value, token.line));
			continue;
		}
		const path = reader.next();
		if (path?.kind !== "string") {
			throw new VdfSyntaxError(`#${kind} needs a path`, token.line);
		}
		directives.push({ kind, path: path.value });
	}
	return { directives, pairs };
}
