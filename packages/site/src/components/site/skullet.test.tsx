/// <reference types="bun" />

// Content that is there from the start does not go through the skeleton
// engine (#1459): the server wrote every such list twice.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToString } from "react-dom/server";
import { ATTR_LOADING, inlineScriptTag } from "skullet";

import { SkeletonOf, useIsSample } from "./skullet";

const SAMPLE = ["sample one"];

function Rows({ rows }: { rows: string[] }) {
	return (
		<ul data-sample={useIsSample()}>
			{rows.map((row) => (
				<li key={row}>{row}</li>
			))}
		</ul>
	);
}

const html = (data: string[] | null, error?: string) =>
	renderToString(
		<SkeletonOf
			className="mt-4"
			data={data}
			error={error}
			label="Loading the rows"
			sample={SAMPLE}
		>
			{(rows) => <Rows rows={rows} />}
		</SkeletonOf>
	);

describe("a skeleton whose data is there from the start", () => {
	test("is its content, once, in the engine's two boxes", () => {
		expect(html(["real row"])).toBe(
			'<div class="relative mt-4"><div><ul data-sample="false"><li>real row</li></ul></div></div>'
		);
	});

	test("still says so when it is handed the sample itself", () => {
		expect(html(SAMPLE)).toContain('data-sample="true"');
	});
});

// The rows of a placeholder are made up, so are the pages they link to. Next
// loads no page ahead from inside these two (patches/next@*.patch).
test("an unseen layout says that it is one", () => {
	const source = readFileSync(
		new URL("./skullet.tsx", import.meta.url),
		"utf8"
	);
	expect(source).toContain('data-unseen-layout=""');
	expect(ATTR_LOADING).toBe("skullet-loading");
});

// patches/skullet@*.patch: the script in the page named each part it hides by
// its path from <html>. With such a rule on the page every part that streams in
// restyles all of it, a second in all on a weak PC (#1459).
test("the script in the page marks what it hides, with no style sheet", () => {
	const script = inlineScriptTag();
	expect(script).toContain('"skullet-covered"');
	expect(script).not.toContain("nth-child");
	expect(script).not.toContain("adoptedStyleSheets");
});

test("without data, or failed, the plain content is not drawn", () => {
	expect(html(null)).not.toContain('class="relative mt-4"');
	expect(html(["real row"], "It broke")).not.toContain("real row");
});
