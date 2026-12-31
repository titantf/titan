/// <reference types="bun" />

// The viewer for slides that draw themselves, open from the page's address.
import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { StageViewer } from "@/components/media-viewer/stage-viewer";

const page = globalThis.document;

afterEach(() => {
	globalThis.document = page;
});

describe("StageViewer", () => {
	test("the first draw is empty when the address opens a slide", () => {
		// The browser has a <body> to draw the viewer in, the server has none.
		// Their first draws must match, or React draws the whole page again
		// (error 418).
		globalThis.document = { body: { nodeType: 1 } } as unknown as Document;
		const html = renderToStaticMarkup(
			<StageViewer
				items={[{ caption: "First medal", id: "one" }]}
				onOpenChange={() => undefined}
				onValueChange={() => undefined}
				open
				render={() => <p>Stage</p>}
				value="one"
			/>
		);
		expect(html).toBe("");
	});
});
