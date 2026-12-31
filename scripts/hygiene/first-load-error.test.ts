// A list keeps its rows when a refresh or a further page of it fails (#5338).
// TanStack Query sets `error` beside the data it already has, so `QueryState`
// gets the error through `firstLoadError(query)`: with `query.error` itself,
// one failed request replaced everything on screen by "Couldn't load this".
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

const ROOT = join(import.meta.dir, "..", "..");
const FOLDERS = ["apps/web/src", "packages/site/src"];
/** The first `error` after each `<QueryState`: its own, whatever stands before it. */
const ERROR_PROP = /<QueryState\b[\s\S]*?\serror=\{(?<value>[^}]*)/gu;
const RAW_ERROR = /^(?:\w+\.)?error$/u;

/** The error comes in as a prop that is only set while there are no rows. */
const PASSED_ON = new Set([
	"apps/web/src/components/admin/mission-submissions/submission-list.tsx",
	"apps/web/src/components/casino/safe-past-codes.tsx",
]);

const rawErrors = (source: string) =>
	[...source.matchAll(ERROR_PROP)].filter((m) =>
		RAW_ERROR.test(m.groups?.value ?? "")
	).length;

describe("a list whose refresh failed", () => {
	test("no QueryState gets the raw error of a query", () => {
		const raw: string[] = [];
		for (const folder of FOLDERS) {
			for (const file of new Glob("**/*.tsx").scanSync(join(ROOT, folder))) {
				const path = `${folder}/${file.replaceAll("\\", "/")}`;
				if (path.endsWith(".test.tsx") || PASSED_ON.has(path)) {
					continue;
				}
				if (rawErrors(readFileSync(join(ROOT, path), "utf8")) > 0) {
					raw.push(path);
				}
			}
		}
		expect(raw).toEqual([]);
	});

	test("the check sees both ways to write it", () => {
		expect(
			rawErrors(`<QueryState
				error={query.error}
				isEmpty={false}`)
		).toBe(1);
		expect(rawErrors("<QueryState\n\terror={error}")).toBe(1);
		expect(rawErrors("<QueryState empty={<b />} error={q.error}")).toBe(1);
		expect(rawErrors("<QueryState\n\terror={firstLoadError(query)}")).toBe(0);
		expect(rawErrors("<QueryState\n\terror={data ? null : q.error}")).toBe(0);
	});
});
