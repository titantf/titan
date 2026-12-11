/// <reference types="bun" />
import { expect, test } from "bun:test";

import { pollInterval } from "./poll";

test("polling stops while the screen is not focused", () => {
	expect(pollInterval(30_000, true)).toBe(30_000);
	expect(pollInterval(30_000, false)).toBe(false);
	expect(pollInterval(0, true)).toBe(false);
});
