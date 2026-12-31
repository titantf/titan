/// <reference types="bun" />
import { expect, test } from "bun:test";
import { Suspense, use } from "react";
import { renderToReadableStream } from "react-dom/server";

import { STREAMED_PARTS_SCRIPT } from "@/lib/streamed-parts";

const INLINE_SCRIPT = /<script[^>]*>([\s\S]*?)<\/script>/g;

function Late({ text }: { text: Promise<string> }) {
	return <p>{use(text)}</p>;
}

/** React's own scripts of a page with one part that comes after the rest. */
async function reactScripts(): Promise<string> {
	const text = new Promise<string>((resolve) => {
		setTimeout(() => resolve("Late part"), 20);
	});
	const stream = await renderToReadableStream(
		<main>
			<Suspense fallback={<p>Loading</p>}>
				<Late text={text} />
			</Suspense>
		</main>
	);
	const html = await new Response(stream).text();
	expect(html).toContain("Late part");
	return [...html.matchAll(INLINE_SCRIPT)].map((found) => found[1]).join(";\n");
}

/** How the part is shown when the part before it was shown at 1.0 s. */
async function showAt(now: number, head: string) {
	const timers: number[] = [];
	let frames = 0;
	const page: Record<string, unknown> = {
		$RB: undefined,
		$RC: undefined,
		$RT: undefined,
		$RV: undefined,
		document: { getElementById: () => ({ previousSibling: {} }) },
		performance: { now: () => now },
		requestAnimationFrame: () => {
			frames += 1;
		},
		setTimeout: (_show: unknown, wait: number) => {
			timers.push(wait);
		},
	};
	page.window = page;
	const run = (script: string) =>
		new Function("page", `with (page) { ${script} }`)(page);
	run(head);
	run("$RT = 1000");
	const scripts = await reactScripts();
	expect(scripts).toContain("$RC(");
	frames = 0;
	run(scripts);
	return { frames, timers };
}

test("React alone holds a part back", async () => {
	expect((await showAt(1000, "")).timers).toEqual([300]);
	expect((await showAt(2050, "")).timers).toEqual([250]);
});

test("a part shows with the next frame", async () => {
	for (const now of [1000, 2050]) {
		// biome-ignore lint/performance/noAwaitInLoops: one page after the other
		const { frames, timers } = await showAt(now, STREAMED_PARTS_SCRIPT);
		expect(timers).toEqual([]);
		expect(frames).toBeGreaterThan(0);
	}
});
