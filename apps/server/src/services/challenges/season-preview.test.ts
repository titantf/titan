import { expect, test } from "bun:test";

import { PET_WEEK } from "./pet-week-pack";
import { NEW_YEAR_2027 } from "./season-pack";
import { opensSoon, PREVIEW_MS } from "./season-preview";

test.each([
	["New Year 2027", NEW_YEAR_2027],
	["Pet Week", PET_WEEK],
])("%s shows a week before it opens, not sooner", (_name, pack) => {
	const start = pack.unlockAt.getTime();
	const set = { seasonKey: pack.key, unlockAt: pack.unlockAt };
	expect(opensSoon(set, new Date(start - PREVIEW_MS - 1))).toBe(false);
	expect(opensSoon(set, new Date(start - PREVIEW_MS))).toBe(true);
	expect(opensSoon(set, new Date(start - 1))).toBe(true);
	expect(opensSoon(set, pack.unlockAt)).toBe(false);
});

test("any other campaign stays a surprise until it opens", () => {
	const now = new Date("2026-12-27T00:00:00Z");
	const unlockAt = new Date(now.getTime() + 3_600_000);
	expect(opensSoon({ seasonKey: "another", unlockAt }, now)).toBe(false);
	expect(opensSoon({ seasonKey: null, unlockAt }, now)).toBe(false);
});
