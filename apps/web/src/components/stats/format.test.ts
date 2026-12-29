import { expect, test } from "bun:test";

import { togetherLabel } from "./format";

test("time together is in words, also when there is none", () => {
	expect(togetherLabel(undefined)).toBe("None");
	expect(togetherLabel(59)).toBe("None");
	expect(togetherLabel(45 * 60)).toBe("45 min");
	expect(togetherLabel(12 * 3600)).toBe("12 h");
});
