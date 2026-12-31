// The launcher parts with fills, not lines: a settings section is a card.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SETTINGS = [
	"components/chat-prefix-row.tsx",
	"components/notice-settings.tsx",
	"components/settings-rows.tsx",
	"pages/settings.tsx",
];

test("the settings have no lines between their rows", () => {
	for (const file of SETTINGS) {
		const text = readFileSync(join(import.meta.dir, "..", file), "utf8");
		expect(text.includes("<Separator"), file).toBe(false);
	}
});
