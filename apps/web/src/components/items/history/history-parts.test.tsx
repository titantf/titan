/// <reference types="bun" />
// An item named in a history or drops sentence keeps the colours of its name.
import { expect, test } from "bun:test";
import type { HistoryItem } from "@hype/contracts/item-history";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { HistoryItemName } from "./history-parts";

const TAG: HistoryItem = {
	id: "a1",
	image: "",
	name: "Name Tag: Sunset",
	quality: "Sacred",
	type: "Name Tag",
};

const draw = (item: HistoryItem) =>
	renderWithSwitches(<HistoryItemName item={item} />, null);

test("a name with colour codes is drawn in its colours", () => {
	const html = draw({
		...TAG,
		colouredName: "Name Tag: #ff0000Sun#0000ffset",
	});
	expect(html).toContain(">Sun</span>");
	expect(html).toContain(">set</span>");
	expect(html).not.toContain("#ff0000Sun");
});

test("a name without them is plain text", () => {
	expect(draw(TAG)).toContain("Name Tag: Sunset</span>");
});
