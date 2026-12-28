import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { missionTitle } from "./mission-title";

describe("a mission's name in a heading", () => {
	test("may break after a plus, not inside a word", () => {
		expect(
			renderToStaticMarkup(<h2>{missionTitle("Ctrl+Alt+Destruction")}</h2>)
		).toBe("<h2>Ctrl+<wbr/>Alt+<wbr/>Destruction</h2>");
	});

	test("stays plain text without one", () => {
		expect(missionTitle("Crash Course")).toBe("Crash Course");
	});
});
