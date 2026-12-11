/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { MUTATION_TIMEOUT_MS } from "@hype/contracts/http-client";

const PROXY_TIMEOUT = /proxyTimeout:\s*(?<proxyTimeout>[\d_]+)/u;

const source = readFileSync(
	new URL("../../next.config.ts", import.meta.url),
	"utf8"
);

/** Body of a top-level `key: { ... }` entry of the config object. */
function block(key: string): string {
	const start = source.indexOf(`\n\t${key}: {`);
	expect(start, key).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n\t},", start));
}

describe("API rewrite proxy", () => {
	test("waits longer than a browser mutation (no opaque 500 mid-commit)", () => {
		// frontend-proxy-timeout-opaque-500: Next's default proxyTimeout is
		// 30 s; a slower API mutation came back as a plain-text 500 while the
		// API kept going.
		const match = PROXY_TIMEOUT.exec(source);
		expect(match).not.toBeNull();
		const proxyTimeout = Number(match?.[1]?.replaceAll("_", ""));
		expect(proxyTimeout).toBeGreaterThan(30_000);
		expect(proxyTimeout).toBeGreaterThan(MUTATION_TIMEOUT_MS);
	});
});

describe("caches that grow on disk", () => {
	test("the fetch data cache stays in memory (perf review 9)", () => {
		// On disk Next writes one fetch-cache file per distinct query string
		// (shop ?q= / ?page=) and never deletes it.
		expect(block("experimental")).toContain("isrFlushToDisk: false");
	});

	test("the image optimiser endpoint is off (perf review 19)", () => {
		// Every <Image> is unoptimized; a live /_next/image let any client
		// make the server resize and cache remote images.
		expect(block("images")).toContain("unoptimized: true");
	});
});
