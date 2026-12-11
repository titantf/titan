/// <reference types="bun" />

/**
 * Dev-only sample routes stay out of production. A route folder named
 * `*-preview`, `*-sample` or `zz-*` (at any depth of `src/app`) renders sample
 * data for design review, so every `page.tsx` / `route.ts` in or below it must
 * open its handler with
 * `if (process.env.NODE_ENV === "production") { notFound(); }`
 * before any other statement: the default-exported page function for a page,
 * every exported HTTP method for a route handler. The pages held out of
 * production until their launch (HELD_UNTIL_LAUNCH) carry the same gate.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";

import { sourceFiles } from "./testing/import-graph";

const APP = join(import.meta.dir, "..", "app");
const DEV_ONLY_SEGMENT = /(?:-preview|-sample)$|^zz-/u;
const ROUTE_FILES = new Set(["page.tsx", "route.ts"]);
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//gu;
const LINE_COMMENT = /^\s*\/\/.*$/gmu;
const GATE =
	/^\s*if\s*\(\s*process\.env\.NODE_ENV\s*===\s*["']production["']\s*\)\s*\{\s*notFound\(\);?\s*\}/u;
const DEFAULT_FUNCTION = /export\s+default\s+(?:async\s+)?function\b[^(]*\(/u;
const DEFAULT_NAME = /export\s+default\s+(?<name>[A-Za-z_$][\w$]*)\s*;/u;
const HTTP_HANDLER =
	/export\s+(?:async\s+)?function\s+(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\s*\(/gu;
/** The smallest walk that still covers the dev-only pages known today. */
const MIN_PAGES = 15;

const stripComments = (source: string): string =>
	source.replace(BLOCK_COMMENT, "").replace(LINE_COMMENT, "");

/** True when a folder of `file`'s path (below `src/app`) is dev-only. */
const isDevOnly = (file: string): boolean =>
	relative(APP, file)
		.split(sep)
		.slice(0, -1)
		.some((segment) => DEV_ONLY_SEGMENT.test(segment));

/**
 * The body of the function whose parameter list opens at `open` (the index
 * of its `(`): the text after the `{` that follows the matching `)`.
 */
const bodyAfter = (code: string, open: number): string | null => {
	let depth = 0;
	for (let i = open; i < code.length; i += 1) {
		if (code[i] === "(") {
			depth += 1;
		} else if (code[i] === ")") {
			depth -= 1;
			if (depth === 0) {
				const brace = code.indexOf("{", i);
				return brace === -1 ? null : code.slice(brace + 1);
			}
		}
	}
	return null;
};

/** The index of the `(` of every function the gate must open. */
const gatedParamLists = (code: string, file: string): number[] => {
	if (basename(file) === "route.ts") {
		return [...code.matchAll(HTTP_HANDLER)].map(
			(match) => match.index + match[0].length - 1
		);
	}
	const inline = DEFAULT_FUNCTION.exec(code);
	if (inline) {
		return [inline.index + inline[0].length - 1];
	}
	const name = DEFAULT_NAME.exec(code)?.[1];
	if (!name) {
		return [];
	}
	const named = new RegExp(
		`(?:async\\s+)?function\\s+${name.replace(/\$/gu, "\\$")}\\s*\\(`,
		"u"
	).exec(code);
	return named ? [named.index + named[0].length - 1] : [];
};

/** Why `file` fails the gate, or null when every handler opens with it. */
const gateProblem = (source: string, file: string): string | null => {
	const code = stripComments(source);
	const lists = gatedParamLists(code, file);
	if (lists.length === 0) {
		return "no default-exported page function (or HTTP handler) found";
	}
	for (const open of lists) {
		const body = bodyAfter(code, open);
		if (body === null || !GATE.test(body)) {
			return 'the handler does not open with `if (process.env.NODE_ENV === "production") { notFound(); }`';
		}
	}
	return null;
};

/** Pages held out of production until their launch, by path below `src/app`. */
const HELD_UNTIL_LAUNCH = [join("(update)", "titan-2", "page.tsx")];

const devOnlyRoutes = sourceFiles(
	APP,
	(file) =>
		ROUTE_FILES.has(basename(file)) &&
		(isDevOnly(file) || HELD_UNTIL_LAUNCH.includes(relative(APP, file)))
);

describe("dev-only sample routes answer 404 in production", () => {
	test(`the walk finds at least ${MIN_PAGES} dev-only routes`, () => {
		expect(devOnlyRoutes.length).toBeGreaterThanOrEqual(MIN_PAGES);
	});

	test("the pages held until launch are in the walk", () => {
		const walked = devOnlyRoutes.map((file) => relative(APP, file));
		for (const page of HELD_UNTIL_LAUNCH) {
			expect(walked).toContain(page);
		}
	});

	test("every dev-only route opens with the production gate", () => {
		const problems = devOnlyRoutes.flatMap((file) => {
			const problem = gateProblem(readFileSync(file, "utf8"), file);
			return problem ? [`${relative(APP, file)}: ${problem}`] : [];
		});
		expect(problems).toEqual([]);
	});

	test("the gate check rejects a page that returns before the gate", () => {
		const late = `export default function P() {
	const x = 1;
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	return x;
}`;
		const gated = `export default async function P({ a }: { a: Promise<{ b: string }> }) {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	return a;
}`;
		const commented = `export default function P() {
	// if (process.env.NODE_ENV === "production") { notFound(); }
	return 1;
}`;
		expect(gateProblem(late, "page.tsx")).not.toBeNull();
		expect(gateProblem(commented, "page.tsx")).not.toBeNull();
		expect(gateProblem(gated, "page.tsx")).toBeNull();
	});
});
