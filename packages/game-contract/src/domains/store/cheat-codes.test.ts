import { describe, expect, test } from "bun:test";
import { cheatCodeOf } from "./cheat-codes";

describe("cheatCodeOf", () => {
	test("matches the item function in any ASCII case", () => {
		expect(cheatCodeOf("Item_CheatCode_disco")?.key).toBe("disco");
		expect(cheatCodeOf("ITEM_CHEATCODE_DISCO")?.key).toBe("disco");
		expect(cheatCodeOf("item_cheatcode_Moonwalk")?.key).toBe("moonwalk");
	});

	test("refuses Unicode look-alikes of s and k (long s, Kelvin sign)", () => {
		expect(cheatCodeOf("Item_CheatCode_diſco")).toBeNull();
		expect(cheatCodeOf("Item_CheatCode_moonwalK")).toBeNull();
	});
});
