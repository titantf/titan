/**
 * The main API call of a page, read from its source (a git ref,
 * ./source.ts): the first `/api/...` GET the page makes in its page.tsx,
 * else in the files beside it, else in the `@/` modules the page imports
 * (one level). Only literals passed to a GET helper (`apiGet*`, `api.get`,
 * a `path:` of a cursor list, `useApi*`, `fetch` without a method) count:
 * a POST, PUT, PATCH or DELETE target is never a page's read. Template holes
 * become `{param}` placeholders named after the page's dynamic segments, so
 * the crawler can fill them with the same value as the page URL.
 */
import { type CodeSource, dirOf } from "./source";

const API_LITERAL = /["`](\/api\/[^"`\s]*)["`]/g;
const HOLE = /\$\{([^}]*)\}/g;
const AT_IMPORT = /from\s+["']@\/([^"']+)["']/g;
const SOURCE_EXT = /\.(tsx?|jsx?)$/;
const TEST_FILE = /\.test\.(tsx?|jsx?)$/;
/** Calls that are side effects of a page view, never its data. */
const NOT_DATA = /\/(view|views|seen|read)$/;
const WORD = /[A-Za-z_$][\w$]*/g;
/** Text right before a literal that makes it a GET read. */
const GET_CALL =
	/(?:\bapiGet\w*|\bapi\.get|\.get|\buseApi\w*|\bfetch|\bgetJson|\bpublicRead)\s*(?:<[^()]*?>)?\s*\(\s*$|\bpath:\s*$/;
/** How far back from a literal the call is looked for. */
const CONTEXT_CHARS = 160;
/** `fetch("/api/x", { method: "POST" })`: the literal is not a read. */
const WRITE_METHOD =
	/^\s*,\s*\{[^}]*\bmethod:\s*["'`](?:POST|PUT|PATCH|DELETE)/i;

/** The literal without its query string (a `?` inside a `${...}` hole is not one). */
export function withoutQuery(literal: string): string {
	let depth = 0;
	for (let i = 0; i < literal.length; i += 1) {
		const char = literal[i];
		if (char === "$" && literal[i + 1] === "{") {
			depth += 1;
			i += 1;
		} else if (char === "{" && depth > 0) {
			depth += 1;
		} else if (char === "}" && depth > 0) {
			depth -= 1;
		} else if (char === "?" && depth === 0) {
			return literal.slice(0, i);
		}
	}
	return literal;
}

/**
 * `/api/x/${encodeURIComponent(id)}?a=1` → `/api/x/{id}` for params ["id"].
 * A hole that names no page param (a component prop) becomes `{?}`: the
 * crawler has no value for it, so the call is reported, not guessed.
 */
export function normaliseApiPath(literal: string, params: string[]): string {
	let index = 0;
	return withoutQuery(literal).replace(HOLE, (_hole, expression: string) => {
		const words: string[] = expression.match(WORD) ?? [];
		const named = params.find((param) => words.includes(param));
		const chosen = named ?? params[Math.min(index, params.length - 1)];
		index += 1;
		return chosen ? `{${chosen}}` : "{?}";
	});
}

/** True when the literal at `index` (length `length`) is a GET read. */
export function isGetRead(
	source: string,
	index: number,
	length: number
): boolean {
	const before = source.slice(Math.max(0, index - CONTEXT_CHARS), index);
	if (!GET_CALL.test(before)) {
		return false;
	}
	return !WRITE_METHOD.test(source.slice(index + length, index + length + 160));
}

/** `/api/...` paths a source text reads with GET, in order of appearance. */
export function apiLiterals(source: string, params: string[]): string[] {
	const paths: string[] = [];
	for (const match of source.matchAll(API_LITERAL)) {
		if (!isGetRead(source, match.index ?? 0, match[0].length)) {
			continue;
		}
		const path = normaliseApiPath(match[1] ?? "", params);
		if (!(NOT_DATA.test(path) || paths.includes(path))) {
			paths.push(path);
		}
	}
	return paths;
}

function siblingSources(source: CodeSource, pageFile: string): string[] {
	const dir = dirOf(pageFile);
	return source
		.files(dir)
		.filter(
			(file) =>
				dirOf(file) === dir &&
				!file.endsWith("/page.tsx") &&
				SOURCE_EXT.test(file) &&
				!TEST_FILE.test(file)
		);
}

function importedSources(
	source: CodeSource,
	text: string,
	srcDir: string
): string[] {
	const files: string[] = [];
	for (const match of text.matchAll(AT_IMPORT)) {
		const base = `${srcDir}/${match[1] ?? ""}`;
		const file = [
			`${base}.ts`,
			`${base}.tsx`,
			`${base}/index.ts`,
			`${base}/index.tsx`,
		].find((candidate) => source.read(candidate) !== null);
		if (file) {
			files.push(file);
		}
	}
	return files;
}

/**
 * Pages whose data comes from a client component the source scan cannot
 * see (or whose first read is not their main one): path as called.
 */
export const MAIN_API_OVERRIDES: Record<string, string> = {
	// CollectionBook reads `/api/inventory/collection/${user}` with the
	// page's user="me" (signed in only; signed out the page shows a lookup).
	"/collection": "/api/inventory/collection/me",
	// The feed's path is a constant (components/items/drops/drop-text.ts).
	"/drops": "/api/items/drops",
	"/profiles/[key]": "/api/social/profiles/resolve?key={key}",
	"/search": "/api/core/search?q=titan",
};

/**
 * The main API path of a page (with `{param}` holes), or null when its
 * source makes no GET read. `srcDir` is apps/web/src (the `@/` alias root).
 */
export function findMainApi(
	source: CodeSource,
	pageFile: string,
	params: string[],
	srcDir: string,
	route?: string
): string | null {
	const override = route ? MAIN_API_OVERRIDES[route] : undefined;
	if (override) {
		return override;
	}
	const text = (file: string) => source.read(file) ?? "";
	const pageSource = text(pageFile);
	const layers = [
		[pageSource],
		siblingSources(source, pageFile).map(text),
		importedSources(source, pageSource, srcDir).map(text),
	];
	for (const sources of layers) {
		for (const sourceText of sources) {
			const [first] = apiLiterals(sourceText, params);
			if (first) {
				return first;
			}
		}
	}
	return null;
}
