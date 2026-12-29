/// <reference types="bun" />
// The docs menu: every row is 44px high for a finger, and a long title wraps
// where it used to be cut ("Developer refere...").
import { describe, expect, test } from "bun:test";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import type { DocsMenuGroup } from "@/lib/docs/menu";
import { DocsMenu } from "./docs-menu";

const ROW = /<(?:a|button) [^>]*>/g;
const TITLE = /<span class="([^"]*)">Developer reference<\/span>/;

const GROUPS: DocsMenuGroup[] = [
	{
		entries: [
			{ pages: [], title: "Home", url: "/docs" },
			{
				pages: [
					{ title: "Basics", url: "/docs/developers/basics" },
					{ otherApp: true, title: "API", url: "/docs/api" },
				],
				title: "Developer reference",
			},
		],
		title: null,
	},
];

const html = renderToStaticMarkup(
	<PathnameContext.Provider value="/docs/developers/basics">
		<DocsMenu groups={GROUPS} />
	</PathnameContext.Provider>
);

describe("DocsMenu", () => {
	test("makes each row tall on a touch screen", () => {
		const rows = html.match(ROW) ?? [];
		expect(rows).toHaveLength(4);
		for (const row of rows) {
			expect(row).toContain("pointer-coarse:min-h-[44px]");
		}
	});

	test("shows the whole title", () => {
		const classes = html.match(TITLE)?.[1] ?? "";
		expect(classes).toContain("break-words");
		expect(classes).not.toContain("truncate");
	});
});
