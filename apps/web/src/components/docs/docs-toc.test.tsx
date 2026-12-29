/// <reference types="bun" />
// "On this page" in the docs: every section is a row a finger can press.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { DocsToc } from "./docs-toc";

const LINK = /<a [^>]*>/g;

describe("DocsToc", () => {
	test("makes each section a tall row on a touch screen", () => {
		const html = renderToStaticMarkup(
			<DocsToc
				items={[
					{ depth: 2, title: "First", url: "#first" },
					{ depth: 3, title: "Second", url: "#second" },
				]}
			/>
		);
		const links = html.match(LINK) ?? [];
		expect(links).toHaveLength(2);
		for (const link of links) {
			expect(link).toContain("pointer-coarse:py-[14px]");
		}
	});
});
