/// <reference types="bun" />
import { expect, test } from "bun:test";

import { playCounts, shortCount } from "./play-counts";

test("says who is online and who is playing", () => {
	expect(playCounts({ online: 12, playing: 5 })).toBe("(12 online, 5 playing)");
});

test("nobody playing, or an unknown server status, leaves playing out", () => {
	expect(playCounts({ online: 12, playing: 0 })).toBe("(12 online)");
	expect(playCounts({ online: 12, playing: null })).toBe("(12 online)");
});

test("nothing read yet, or nobody around, is no 0", () => {
	expect(playCounts(undefined)).toBeNull();
	expect(playCounts({ online: 0, playing: 0 })).toBeNull();
});

test("large numbers are short", () => {
	expect(shortCount(999)).toBe("999");
	expect(shortCount(1000)).toBe("1K");
	expect(shortCount(1299)).toBe("1.2K");
	expect(shortCount(9999)).toBe("9.9K");
	expect(shortCount(12_345)).toBe("12.3K");
});
