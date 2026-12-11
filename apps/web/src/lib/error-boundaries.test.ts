/// <reference types="bun" />
/**
 * Every route error boundary's "Try again" must refetch: `reset()` alone
 * re-renders the cached RSC payload that holds the error, so a transient
 * API failure of a server component could only be cleared by a full reload
 * (frontend-boundary-retry-no-refetch).
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const APP = join(import.meta.dir, "../app");
const BOUNDARY = /^(?:global-)?error\.tsx$/u;
const RESET_ONLY = /onClick=\{reset\}/u;
const USES_RETRY = /\bretry\b/u;

const boundaries = (dir: string, out: string[] = []): string[] => {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			boundaries(path, out);
		} else if (BOUNDARY.test(name)) {
			out.push(path);
		}
	}
	return out;
};

describe("error boundaries", () => {
	const files = boundaries(APP);

	test("there are boundaries to check", () => {
		expect(files.length).toBeGreaterThanOrEqual(4);
	});

	for (const file of files) {
		test(`${file.slice(APP.length)} retries with a refetch`, () => {
			const source = readFileSync(file, "utf8");
			expect(source).not.toMatch(RESET_ONLY);
			// Either takes Next's `retry` prop or delegates to a boundary that does.
			expect(source).toMatch(USES_RETRY);
		});
	}
});
