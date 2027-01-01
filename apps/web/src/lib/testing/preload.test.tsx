/// <reference types="bun" />

// The first skeleton a test draws has its loading text (#6855). In a process of
// its own, so no other test file can have loaded the engine before.
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const WEB = join(import.meta.dir, "../../..");

const DRAW = `
	const { createElement } = await import("react");
	const { renderToStaticMarkup } = await import("react-dom/server");
	const { LoadingPart, SkeletonOf } = await import("@/components/site/skullet");
	const label = "Loading it";
	console.log(
		renderToStaticMarkup(createElement(LoadingPart, { label, loading: true }, "x")).includes(label),
		renderToStaticMarkup(createElement(SkeletonOf, { children: (row) => row, data: null, label, sample: "x" })).includes(label)
	);
`;

const firstSkeletons = (...preload: string[]) => {
	const run = spawnSync(process.execPath, [...preload, "--eval", DRAW], {
		cwd: WEB,
		encoding: "utf8",
	});
	return run.stdout.trim() || run.stderr;
};

test("the first skeleton of a test run has its loading text", () => {
	expect(firstSkeletons("--preload", "./src/lib/testing/preload.ts")).toBe(
		"true true"
	);
});

// When this fails, Next draws the waiting text itself and the preload can go.
test("without the preload it would be empty", () => {
	expect(firstSkeletons()).toBe("false false");
});
