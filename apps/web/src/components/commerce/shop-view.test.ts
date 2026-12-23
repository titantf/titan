/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const source = readFileSync(
	new URL("./shop-list-hooks.ts", import.meta.url),
	"utf8"
);

describe("shop filters in the URL", () => {
	test("a filter change rewrites the URL without re-running the server page", () => {
		// Perf review 11: router.replace re-rendered /shop on the server (one
		// more catalogue fetch) while the client query fetched the same page.
		expect(source).toContain("window.history.replaceState(");
		expect(source).not.toContain("router.replace(");
		expect(source).not.toContain("useRouter");
	});
});
