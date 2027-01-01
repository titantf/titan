/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { newNotices } from "./new-notices";

const OPENED = Date.parse("2027-01-01T12:00:00Z");
const notice = (id: string, minutes: number, read = false) => ({
	createdAt: new Date(OPENED + minutes * 60_000).toISOString(),
	id,
	read,
});
const ids = (list: { id: string }[]) => list.map(({ id }) => id);

describe("corner notices", () => {
	test("one marked as unread again is no news (#6673)", () => {
		const newest = [notice("b", -5), notice("a", -60)];
		expect(newNotices(newest, new Set(), OPENED)).toEqual([]);
	});

	test("two that arrive close together both show, each once (#6674)", () => {
		const shown = new Set<string>();
		const newest = [notice("c", 2), notice("b", 1), notice("a", -60)];
		const first = ids(newNotices(newest, shown, OPENED));
		expect(first).toEqual(["c", "b"]);
		for (const id of first) {
			shown.add(id);
		}
		expect(newNotices(newest, shown, OPENED)).toEqual([]);
	});

	test("one that was read meanwhile does not show", () => {
		expect(newNotices([notice("a", 1, true)], new Set(), OPENED)).toEqual([]);
	});
});
