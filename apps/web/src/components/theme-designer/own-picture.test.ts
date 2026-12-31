import { describe, expect, test } from "bun:test";

import { checkUploaded } from "./own-picture";

const MIN_WIDTH = 256;

describe("an uploaded picture for a design", () => {
	const check = (animated: boolean, width: number, fails = false) => {
		const removed: string[] = [];
		const trouble = checkUploaded(
			{ animated, id: "a1", width },
			MIN_WIDTH,
			(id) => {
				removed.push(id);
				return fails ? Promise.reject(new Error("offline")) : Promise.resolve();
			}
		);
		return { removed, trouble };
	};

	test("one that fits is kept", () => {
		expect(check(false, MIN_WIDTH)).toEqual({ removed: [], trouble: null });
	});

	test("the file of a refused one is deleted again", () => {
		const moving = check(true, 512);
		expect(moving.trouble).toContain("animated");
		expect(moving.removed).toEqual(["a1"]);
		const narrow = check(false, 100);
		expect(narrow.trouble).toContain("100 pixels wide");
		expect(narrow.removed).toEqual(["a1"]);
	});

	test("a delete that fails changes nothing for the player", () => {
		expect(check(true, 512, true).trouble).toContain("animated");
	});
});
