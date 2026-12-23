// Finds a lowercase "titan" used as the name in text people read. The name is
// "Titan"; the address titan.tf, code names, paths and commands stay lowercase.
// It reads quoted text with a space in it, one-word labels, JSX text and docs
// pages, and skips comments. Used by titan-name.test.ts.

/** The word on its own: not titan.tf, titan-items, titan_x, !titan or @titan. */
const NAME =
	/(?<![\w./:@#\\$_{=`!+-])titan(?=['\u2019]s\b|[\s,!?;)\]<"]|:\s+\S|\.(?:\s|$|["<])|$)/g;
const DOUBLE = /"((?:[^"\\\n]|\\.)*)"/g;
/** Not the apostrophe in "don't": a quote opens after a space or a bracket. */
const SINGLE = /(?<=[\s([{:=,])'((?:[^'\\\n]|\\.)*)'(?=[\s)\]},;:])/g;
const TEMPLATE = /`((?:[^`\\]|\\[\s\S])*)`/g;
/** Text between two tags, or between a tag and a `{value}`. */
const JSX_TEXT = /(?<=[>}])[^<>{}]*(?=[<{])/g;
/** What code between two brackets has and text does not. */
const CODE = /[=]>|[=[\]|&]|\b(?:const|let|return|import|export|function)\b/;
/** `label: "titan"`, `title="titan"`: one word, but people read it. */
const LABEL =
	/\b(?:label|title|heading|alt|placeholder|aria-label)["']?\s*[:=]\s*\{?["'`](titan)["'`]/g;
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;
const LINE_COMMENT = /(^|\s)\/\/[^\n]*/g;
/** Words the search listens for, and the tests at the end of a Rust file. */
const KEYWORDS = /\bkeywords["']?\s*[:=]\s*(?:\[[^\]]*\]|"[^"]*")/g;
const RUST_TESTS = /#\[cfg\(test\)\]\s*mod \w+ \{[\s\S]*$/;
const FENCE = /^(\s*)(```|~~~)[\s\S]*?^\1\2\s*$/gm;
const INLINE_CODE = /`[^`\n]*`/g;
const LINK_TARGET = /\]\([^)\n]*\)/g;
const NOT_NEWLINE = /[^\n]/g;
const SPACE = /\s/;
const DOCS = /\.mdx?$/;
const JSX = /\.tsx$/;
const SCRIPT = /\.(?:tsx?|m?js)$/;

export interface Found {
	line: number;
	text: string;
}

/** The same length and the same lines, with nothing on them. */
const blank = (text: string) => text.replace(NOT_NEWLINE, " ");

/** Every lowercase name in one file, by line. */
export function lowercaseNames(path: string, source: string): Found[] {
	if (!source.includes("titan")) {
		return [];
	}
	const at = new Set<number>();
	const read = (text: string, offset: number) => {
		for (const match of text.matchAll(NAME)) {
			at.add(offset + match.index);
		}
	};
	if (DOCS.test(path)) {
		read(
			source
				.replace(FENCE, blank)
				.replace(BLOCK_COMMENT, blank)
				.replace(INLINE_CODE, blank)
				.replace(LINK_TARGET, blank),
			0
		);
	} else {
		const code = source
			.replace(BLOCK_COMMENT, blank)
			.replace(LINE_COMMENT, blank)
			.replace(KEYWORDS, blank)
			.replace(RUST_TESTS, blank);
		const quoted = SCRIPT.test(path) ? [DOUBLE, SINGLE, TEMPLATE] : [DOUBLE];
		for (const kind of quoted) {
			for (const match of code.matchAll(kind)) {
				// One word in quotes is a key; a sentence has a space.
				if (SPACE.test(match[1] ?? "")) {
					read(match[1] ?? "", match.index + 1);
				}
			}
		}
		for (const match of code.matchAll(LABEL)) {
			at.add(match.index + match[0].lastIndexOf("titan"));
		}
		if (JSX.test(path)) {
			for (const match of code.matchAll(JSX_TEXT)) {
				if (!CODE.test(match[0])) {
					read(match[0], match.index);
				}
			}
		}
	}
	const lines = source.split("\n");
	const found = new Set(
		[...at].map((index) => source.slice(0, index).split("\n").length)
	);
	return [...found]
		.sort((a, b) => a - b)
		.map((line) => ({ line, text: (lines[line - 1] ?? "").trim() }));
}
