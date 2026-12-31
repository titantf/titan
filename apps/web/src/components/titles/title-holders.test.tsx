/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { TitleHoldersRow } from "@hype/contracts/title-holders";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { EarnedTitles } from "./earned-titles";
import { EarnedTitlesFailed } from "./earned-titles-failed";
import { TitleHolderLine } from "./title-holders";

const ROW: TitleHoldersRow = {
	color: null,
	count: 2,
	holders: [],
	icon: null,
	id: "event.test",
	itemId: null,
	kind: "event",
	name: "Test title",
	since: "2025-12-18T00:00:00.000Z",
	tone: null,
	until: null,
};

describe("TitleHolderLine", () => {
	test("the day goes to a second line before a name is cut", () => {
		const html = renderToStaticMarkup(<TitleHolderLine row={ROW} />);
		expect(html).toContain("2 players");
		expect(html).toContain("since Dec 18, 2025");
		const line = html.slice(html.indexOf("Test title"));
		expect(line).toContain('<span class="flex min-w-0 flex-wrap ');
		expect(line).toContain(
			'<span class="flex shrink-0 items-center gap-1.5"><time'
		);
	});
});

describe("EarnedTitles", () => {
	test("a list that could not be read says so, with a retry", () => {
		const html = renderToStaticMarkup(
			<AppRouterContext.Provider value={{} as AppRouterInstance}>
				<EarnedTitlesFailed />
			</AppRouterContext.Provider>
		);
		expect(html).toContain("load the earned titles");
		expect(html).toContain("Retry</button>");
	});

	test("a title keeps its place on a phone until it is drawn", () => {
		const html = renderToStaticMarkup(<EarnedTitles rows={[ROW]} />);
		expect(html).toContain("max-sm:[content-visibility:auto]");
		// One line: the two holders who are not named.
		expect(html).toContain("contain-intrinsic-block-size:auto 5.5rem");
		expect(html).not.toContain("Show more titles");
	});

	test("draws the first titles, the rest as the reader gets there", () => {
		const rows = Array.from({ length: 17 }, (_, at) => ({
			...ROW,
			id: `event.${at}`,
			name: `Title ${at + 1}.`,
		}));
		const html = renderToStaticMarkup(<EarnedTitles rows={rows} />);
		expect(html).toContain("Title 3.");
		expect(html).not.toContain("Title 4.");
		expect(html).toContain("Show more titles");
	});
});
