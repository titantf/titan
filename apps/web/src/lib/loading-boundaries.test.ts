/// <reference types="bun" />
/**
 * A `loading.tsx` sends HTTP 200 before the page below it runs, so its
 * `notFound()` becomes a page that says "not found" with status 200, and its
 * redirect one that only browsers follow (docs/CONVENTIONS.md, Boundaries).
 * A page with a link to share keeps its real status: no `loading.tsx` there.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const APP = join(import.meta.dir, "../app");
const NOT_FOUND = /\bnotFound\(\)/;
const DYNAMIC = /\[[^\]]+\]$/;

/** Private chats: only their members get past the sign-in. */
const PRIVATE = [
	"(site)/(chat)/messages/[steamId]",
	"(site)/(chat)/messages/group/[id]",
];

const LOADINGS = readdirSync(APP, { encoding: "utf8", recursive: true })
	.map((path) => path.replaceAll("\\", "/"))
	.filter((path) => path.endsWith("/loading.tsx"))
	.map((path) => path.slice(0, -"/loading.tsx".length));

const answersMissing = (segment: string) => {
	const page = join(APP, segment, "page.tsx");
	return existsSync(page) && NOT_FOUND.test(readFileSync(page, "utf8"));
};

describe("loading.tsx", () => {
	test("there are some to check", () => {
		expect(LOADINGS.length).toBeGreaterThan(10);
	});

	test("none on a detail page that answers 404", () => {
		const wrong = LOADINGS.filter(
			(segment) => DYNAMIC.test(segment) && answersMissing(segment)
		);
		expect(wrong.sort()).toEqual(PRIVATE);
	});
});
