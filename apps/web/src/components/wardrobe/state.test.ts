import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { progressOf, unlockState } from "./state";

const stance = { id: "stance-1", priceCents: 1800 };

describe("wardrobe unlock state", () => {
	test("signed out, owned, ready and short", () => {
		expect(unlockState(stance, null)).toEqual({ kind: "signed-out" });
		expect(unlockState(stance, { balance: 0, owned: ["stance-1"] })).toEqual({
			kind: "owned",
		});
		expect(unlockState(stance, { balance: 1800, owned: [] })).toEqual({
			kind: "ready",
		});
		expect(unlockState(stance, { balance: 900, owned: [] })).toEqual({
			missingCents: 900,
			kind: "short",
		});
	});

	test("progress toward an item", () => {
		expect(progressOf(stance, 900)).toEqual({
			missingCents: 900,
			ready: false,
		});
		expect(progressOf(stance, 9000)).toMatchObject({
			ready: true,
		});
	});

	test("the page no longer says the Wardrobe is closed", () => {
		// The unlock action is in wardrobe-dialog.tsx.
		const view = ["wardrobe-dialog.tsx", "wardrobe-parts.tsx"]
			.map((file) => readFileSync(join(import.meta.dir, file), "utf8"))
			.join("\n");
		expect(view).not.toContain("Nothing can be bought here yet");
		expect(view).not.toContain("Unlocks with the Wardrobe update");
		expect(view).not.toContain("Coming soon");
		expect(view).not.toContain("before it\n\t\t\t\topens");
		expect(view).toContain("Hold to unlock for");
	});
});
