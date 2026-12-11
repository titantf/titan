/// <reference types="bun" />
// The serial of a drops row links to the copy's history page (/item/<serial>)
// only while the API's items switch is on (ITEMS_HISTORY_ENABLED): /drops
// itself shows with the switch off, so there the serial is plain text and no
// link leads to a 404.
import { describe, expect, test } from "bun:test";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { SerialLink } from "./drop-row";

const render = (items: boolean | null, serial: number | null = 12_045) =>
	renderWithSwitches(
		<SerialLink serial={serial} />,
		items === null ? null : { ...allSwitches(false), items }
	);

describe("a drops row's serial", () => {
	test("items off: the number as plain text, no link", () => {
		const html = render(false);
		expect(html).not.toContain("<a");
		expect(html).not.toContain("/item/");
		expect(html).toContain("12,045");
	});

	test("before the switches arrive: no link either", () => {
		expect(render(null)).not.toContain("<a");
	});

	test("items on: links to the copy's history", () => {
		expect(render(true)).toContain('href="/item/12045"');
	});

	test("a row of several copies has no serial at all", () => {
		expect(render(true, null)).toBe("");
		expect(render(false, null)).toBe("");
	});
});
