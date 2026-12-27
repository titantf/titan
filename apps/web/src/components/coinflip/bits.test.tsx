import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { SideDot } from "./bits";
import { SIDE_DOT, SIDE_LABEL } from "./lib";
import type { Side } from "./types";

const SIDES: readonly Side[] = [1, 2];

describe("SideDot", () => {
	test("each side shows its word beside its colour", () => {
		for (const side of SIDES) {
			const html = renderToStaticMarkup(<SideDot side={side} />);
			expect(html).toContain(SIDE_DOT[side]);
			expect(html).toContain(`>${SIDE_LABEL[side]}</span>`);
			expect(html).toContain(`>${SIDE_LABEL[side]} side</span>`);
		}
	});

	test("a title is what screen readers get", () => {
		const html = renderToStaticMarkup(
			<SideDot side={1} title="The host chose red." />
		);
		expect(html).toContain(">Red</span>");
		expect(html).toContain(">The host chose red.</span>");
	});

	test("beside text that names the side it is the dot alone", () => {
		for (const side of SIDES) {
			const html = renderToStaticMarkup(<SideDot decorative side={side} />);
			expect(html).toContain('aria-hidden="true"');
			expect(html).not.toContain(`>${SIDE_LABEL[side]}`);
		}
	});
});
