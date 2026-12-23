// The rotating chat tips (titan-chat/tips_data.sp): a tip with an {{open:}} tag
// shows only while the site takes applications for that position, so its key
// must be one the bootstrap sends, and the card designer tip (#897) must link
// the form.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { CARD_DESIGNER_APPLY_HREF } from "../../packages/contracts/src/card-designers";
import { ApplicationsSection } from "../../packages/game-contract/src/domains/server-admin";

const DATA = "game/tf/addons/sourcemod/scripting/titan-chat/tips_data.sp";
const TIP_RE = /^\t"(?<tip>.*)",?$/gmu;
const OPEN_RE = /\{\{open:(?<key>[^}]*)\}\}/gu;

const source = readFileSync(join(import.meta.dir, "..", "..", DATA), "utf8");
const tips = [...source.matchAll(TIP_RE)].map((m) => m.groups?.tip ?? "");

describe("chat tips", () => {
	test("every {{open:}} key is in the applications section", () => {
		const keys = tips.flatMap((tip) =>
			[...tip.matchAll(OPEN_RE)].map((m) => m.groups?.key ?? "")
		);
		expect(keys.length).toBeGreaterThan(0);
		for (const key of keys) {
			expect(Object.keys(ApplicationsSection.shape)).toContain(key);
		}
	});

	test("the card designer tip links the form and stops when it closes", () => {
		const calls = tips.filter((tip) => tip.includes(CARD_DESIGNER_APPLY_HREF));
		expect(calls.length).toBeGreaterThan(0);
		for (const tip of calls) {
			expect(tip).toStartWith("{{open:cardDesigner}}");
			expect(tip).toContain(`\`titan.tf${CARD_DESIGNER_APPLY_HREF}\``);
		}
	});
});
