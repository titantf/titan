/// <reference types="bun" />

import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { CareerLevelChip } from "./career-level-chip";

// The first render is the one before the art's chunk is in (#3098).
test("the button has a name before its picture is in", () => {
	const html = renderToStaticMarkup(<CareerLevelChip level={9} />);
	expect(html).toContain('role="button"');
	expect(html).toContain(">Career level</span>");
	expect(html).not.toContain("<svg");
});
