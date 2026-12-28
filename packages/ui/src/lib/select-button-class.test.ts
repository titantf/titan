import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { selectButtonClass } from "./select-button-class";

test("the button looks the same before and after the select loads", () => {
	const select = readFileSync(
		new URL("../components/select.tsx", import.meta.url),
		"utf8"
	);
	expect(select).toContain(`"${selectButtonClass}"`);
});
