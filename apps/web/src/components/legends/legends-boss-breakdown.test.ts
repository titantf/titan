/// <reference types="bun" />
// "Over time" in the boss stats shows its hours in the zone the viewer picked
// in Settings, like the other times on the page.
import { expect, test } from "bun:test";

import { pointLabel } from "./legends-boss-breakdown";

const AT = "2026-12-20T20:30:00.000Z";

test("an hour is on the viewer's clock", () => {
	const singapore = pointLabel(AT, "hour", "Asia/Singapore");
	expect(singapore).toContain("21");
	expect(singapore).toContain("04:30");
	const newYork = pointLabel(AT, "hour", "America/New_York");
	expect(newYork).toContain("20");
	expect(newYork).not.toContain("04:30");
});

test("a day has no time, and no date is empty", () => {
	expect(pointLabel(AT, "day", "Asia/Singapore")).not.toContain("30");
	expect(pointLabel("", "hour", "Asia/Singapore")).toBe("");
});
