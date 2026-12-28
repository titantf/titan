/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { TitleHoldersRow } from "@hype/contracts/title-holders";
import { renderToStaticMarkup } from "react-dom/server";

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
