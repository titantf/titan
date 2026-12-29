/// <reference types="bun" />
import { expect, test } from "bun:test";

import { TAP_AREA } from "@/lib/tap-area";
import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { ChipField, ColourField } from "./plus-try-options";

const PRESSABLE = /<button[^>]*aria-pressed=[^>]*>/g;

test("every paint can is finger-sized on a phone", () => {
	const html = renderWithSwitches(
		<ColourField label="Tag colour" onChange={() => undefined} value="" />,
		null
	);
	const cans = html.match(PRESSABLE) ?? [];
	expect(cans.length).toBeGreaterThan(20);
	for (const can of cans) {
		expect(can).toContain(TAP_AREA);
	}
});

test("every chip is finger-sized on a phone", () => {
	const html = renderWithSwitches(
		<ChipField
			label="Quality"
			onChange={() => undefined}
			options={[
				{ label: "Unique", value: "a" },
				{ label: "Strange", value: "b" },
			]}
			value="a"
		/>,
		null
	);
	const chips = html.match(PRESSABLE) ?? [];
	expect(chips).toHaveLength(2);
	for (const chip of chips) {
		expect(chip).toContain(TAP_AREA);
	}
});
