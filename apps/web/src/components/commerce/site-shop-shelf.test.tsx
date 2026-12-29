/// <reference types="bun" />
// The kind chips are 24px high in a row that scrolls sideways. The shared
// touch area grows only as far as the row has room, or the row scrolls down.
import { expect, test } from "bun:test";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { SiteKindChips } from "./site-shop-shelf";

const ROW = /<fieldset[^>]*class="([^"]*)"/;
const GROWS = /max-sm:\[--tap-y:-(\d+)px\]/;
const ROOM = /max-sm:py-\[(\d+)px\]/;
const CHIP_PX = 24;
const FINGER_PX = 44;

const rowClasses = (wrap: boolean) =>
	renderWithSwitches(
		<SiteKindChips
			group={null}
			groups={[{ id: "hat", label: "Hats" }]}
			onGroup={() => undefined}
			wrap={wrap}
		/>,
		null
	).match(ROW)?.[1] ?? "";

test("a chip of the sideways row is finger-sized on a phone", () => {
	const classes = rowClasses(false);
	const room = Number(classes.match(ROOM)?.[1]);
	// The area starts inside the chip's own border of one pixel.
	const grows = Number(classes.match(GROWS)?.[1]) - 1;
	expect(CHIP_PX + 2 * grows).toBeGreaterThanOrEqual(FINGER_PX);
	expect(room).toBeGreaterThanOrEqual(grows);
});

test("a row that wraps keeps the shared area", () => {
	const classes = rowClasses(true);
	expect(classes).toContain("flex-wrap");
	expect(classes).not.toContain("--tap-y");
});
