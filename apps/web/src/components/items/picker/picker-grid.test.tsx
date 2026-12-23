/// <reference types="bun" />
// A blocked tile takes no tap; its action is a button of its own (#1525).
import { describe, expect, test } from "bun:test";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import type { PickerItem } from "./model";
import { PickerGrid } from "./picker-grid";

const item = (id: string, blocked: string | null): PickerItem => ({
	blocked,
	id,
	image: "",
	name: "Party Hat",
	quality: "Rare",
});

const render = (items: PickerItem[]) =>
	renderWithSwitches(
		<PickerGrid
			blockedAction={({ id }) => <button type="button">Free {id}</button>}
			items={items}
			onToggle={() => undefined}
			picked={new Set()}
		/>,
		null
	);

describe("the action of a blocked item", () => {
	test("sits after the tile, never inside it", () => {
		const html = render([item("one", "Worn in a loadout.")]);
		const action = html.indexOf("Free one");
		expect(action).toBeGreaterThan(html.indexOf("</button>"));
		expect(html).toContain('aria-disabled="true"');
	});

	test("an item that can be picked has none", () => {
		expect(render([item("two", null)])).not.toContain("Free two");
	});
});
