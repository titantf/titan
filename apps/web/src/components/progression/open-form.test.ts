/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { type OpenForm, shownForm } from "./open-form";

interface Loaded {
	names: string[];
	version: string;
}
const start = (loaded: Loaded) => loaded.names.join(", ");
const first: Loaded = { names: ["a", "b"], version: "1" };
const second: Loaded = { names: ["c"], version: "2" };

describe("a form whose data loads again (#4266)", () => {
	test("typed text stays, with the version it was typed over", () => {
		const opened = shownForm(null, first, start);
		const typed: OpenForm<Loaded, string> = {
			...opened,
			value: `${opened.value}, typed`,
		};
		// The same data again, and data somebody else saved.
		for (const loaded of [{ ...first }, second]) {
			const shown = shownForm(typed, loaded, start);
			expect(shown.value).toBe("a, b, typed");
			expect(shown.base.version).toBe("1");
		}
	});

	test("an untouched form follows the data", () => {
		expect(shownForm(null, first, start).value).toBe("a, b");
		expect(shownForm(null, second, start)).toEqual({
			base: second,
			value: "c",
		});
	});
});
