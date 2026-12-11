import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { progressOf, unlockState } from "./state";

const stance = { id: "stance-1", priceCents: 1800 };
const RATE = 600;

describe("wardrobe unlock state", () => {
	test("signed out, owned, ready and short", () => {
		expect(unlockState(stance, null, RATE)).toEqual({ kind: "signed-out" });
		expect(
			unlockState(stance, { balance: 0, owned: ["stance-1"] }, RATE)
		).toEqual({ kind: "owned" });
		expect(unlockState(stance, { balance: 1800, owned: [] }, RATE)).toEqual({
			kind: "ready",
		});
		expect(unlockState(stance, { balance: 900, owned: [] }, RATE)).toEqual({
			hoursLeft: 1.5,
			kind: "short",
		});
	});

	test("progress toward an item", () => {
		expect(progressOf(stance, 900, RATE)).toEqual({
			hoursLeft: 1.5,
			percent: 50,
			ready: false,
		});
		expect(progressOf(stance, 9000, RATE)).toMatchObject({
			percent: 100,
			ready: true,
		});
	});

	test("the page no longer says the Wardrobe is closed", () => {
		// The page is split in three files; the unlock action is in wardrobe-dialog.tsx.
		const view = [
			"wardrobe-view.tsx",
			"wardrobe-dialog.tsx",
			"wardrobe-parts.tsx",
		]
			.map((file) => readFileSync(join(import.meta.dir, file), "utf8"))
			.join("\n");
		expect(view).not.toContain("Nothing can be bought here yet");
		expect(view).not.toContain("Unlocks with the Wardrobe update");
		expect(view).not.toContain("Coming soon");
		expect(view).not.toContain("before it\n\t\t\t\topens");
		expect(view).toContain("Hold to unlock for");
	});
});
