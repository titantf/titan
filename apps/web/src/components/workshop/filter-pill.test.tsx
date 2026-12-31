/// <reference types="bun" />

// A filter in use was a plain text to the keyboard: only a mouse took it off.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { FilterPill } from "./filter-pill";

test("a filter in use is a button that says what it does", () => {
	const html = renderToStaticMarkup(
		<FilterPill label="Map" onRemove={() => undefined} />
	);
	expect(html.startsWith("<button")).toBe(true);
	expect(html).toContain('type="button"');
	expect(html).toContain('aria-label="Remove the filter Map"');
});
