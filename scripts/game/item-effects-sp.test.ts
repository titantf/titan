// The generated SourcePawn data of the text item types stays in step with
// @hype/contracts (`bun run game:test`).
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { ITEM_EFFECTS_INC, renderItemEffectsInclude } from "./item-effects-sp";

test("include/titan/item-effects-data.inc is up to date", () => {
	const have = readFileSync(ITEM_EFFECTS_INC, "utf8").replaceAll("\r\n", "\n");
	expect(have).toBe(renderItemEffectsInclude());
});

test("the palette and the lists are plain SourcePawn strings", () => {
	const inc = renderItemEffectsInclude();
	expect(inc).toContain('"FFFFFF"');
	expect(inc).toContain("TITAN_FX_SLOT_CHATBUBBLE8");
	expect(inc.includes("—")).toBe(false);
});
