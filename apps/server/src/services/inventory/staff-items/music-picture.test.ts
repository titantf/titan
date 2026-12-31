// A music track goes in with a picture of its own (#5173).
import { describe, expect, test } from "bun:test";

import { ALL_CONFIRMED, attempt, BASE, codeOf } from "./rules.fixtures";

const make = (image: string, type = "Taunt Reaction") =>
	codeOf(() =>
		attempt({
			before: { ...BASE, function: "", type },
			creating: true,
			flags: ALL_CONFIRMED,
			set: { image, name: "Shred Alert: New" },
		})
	);

describe("the picture of a new music track", () => {
	test("none, or the one tracks shared, is refused", () => {
		for (const image of ["", "images/items/taunt_effect_3.png"]) {
			expect(make(image)).toBe("400 ITEM_MUSIC_PICTURE");
		}
		expect(
			make("images/items/ubercharge_effect.png", "Ubercharge Reaction")
		).toBe("400 ITEM_MUSIC_PICTURE");
	});

	test("one of its own is fine", () => {
		expect(make("https://media.titan.tf/uploads/new.webp")).toBe("ok");
	});
});
