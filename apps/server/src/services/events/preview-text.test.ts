// Event cards never show raw markup.
//   cd apps/server && bun test src/services/events/preview-text.test.ts
import { describe, expect, test } from "bun:test";

import { previewText } from "./queries";

describe("event previewText", () => {
	test("old titan.tf tags leave only their text", () => {
		expect(
			previewText(
				"[center][color: orange]Easter egg hunt[/color][/center]\n[img]https://titan.tf/egg.png[/img] Find all [b]12[/b] eggs."
			)
		).toBe("Easter egg hunt Find all 12 eggs.");
	});

	test("Markdown images drop out", () => {
		expect(
			previewText("![banner](https://titan.tf/b.png) Double XP weekend")
		).toBe("Double XP weekend");
	});
});
