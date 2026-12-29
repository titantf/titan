/// <reference types="bun" />
// Perf review 20: the forum thread page awaited the thread before it started
// the comment and related-thread reads (two round trips in sequence).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const page = readFileSync(
	new URL("../app/(site)/forum/thread/[id]/page.tsx", import.meta.url),
	"utf8"
);
const body = page.slice(page.indexOf("export default async function"));

const EARLY_READ = /early && canonicalId === id\s*\? early/;

describe("forum thread page reads", () => {
	test("an ObjectId starts comments and related threads with the thread", () => {
		const early = body.indexOf("threadReads(id, sort)");
		const thread = body.indexOf("await getThread(id)");
		expect(early).toBeGreaterThan(-1);
		expect(thread).toBeGreaterThan(early);
	});

	test("the early reads are reused only for the canonical id", () => {
		expect(body).toMatch(EARLY_READ);
		// A read nobody awaits (missing or deleted thread) must not reject
		// unhandled.
		expect(page).toContain("reads.catch(() => undefined)");
	});
});

test("a deleted thread, which still answers, stays out of search", () => {
	expect(page).toContain('return { ...NOINDEX, title: "Deleted thread" };');
});
