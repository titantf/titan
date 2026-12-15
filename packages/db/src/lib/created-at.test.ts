import { describe, expect, test } from "bun:test";
import { Types } from "mongoose";

import { createdAtOf, createdIsoOf, dateOrNull, isoOrNull } from "./created-at";

const WRITTEN = new Date("2026-12-09T00:42:00.000Z");
const id = Types.ObjectId.createFromTime(WRITTEN.getTime() / 1000);

describe("createdAtOf", () => {
	test("createdAt when the row has one", () => {
		const at = new Date("2019-05-01T10:00:00.000Z");
		expect(createdAtOf({ _id: id, createdAt: at })).toBe(at);
	});

	test("an imported row without createdAt: the time its ObjectId was written", () => {
		// market_listings as the 9 Dec 2026 import wrote them (no createdAt)
		expect(createdIsoOf({ _id: id })).toBe(WRITTEN.toISOString());
		expect(createdIsoOf({ _id: id, createdAt: null })).toBe(
			WRITTEN.toISOString()
		);
		expect(createdIsoOf({ _id: String(id) })).toBe(WRITTEN.toISOString());
	});

	test("an invalid date or a non-ObjectId id never throws", () => {
		expect(createdAtOf({ _id: id, createdAt: new Date(Number.NaN) })).toEqual(
			WRITTEN
		);
		expect(createdAtOf({ _id: 42 })).toEqual(new Date(0));
	});

	test("the legacy zero date counts as missing", () => {
		// a user row of the import: createdAt 1970-01-01, the PHP "unknown"
		expect(createdAtOf({ _id: id, createdAt: new Date(0) })).toEqual(WRITTEN);
	});
});

describe("isoOrNull / dateOrNull", () => {
	test("a real date, a date string and epoch milliseconds", () => {
		const at = new Date("2019-05-01T10:00:00.000Z");
		expect(isoOrNull(at)).toBe(at.toISOString());
		expect(isoOrNull("2019-05-01T10:00:00Z")).toBe(at.toISOString());
		expect(isoOrNull(at.getTime())).toBe(at.toISOString());
		expect(dateOrNull(at)).toBe(at);
	});

	test("import-shaped rows give null and never throw", () => {
		// a challenge set without unlockAt, a campaign without startsAt,
		// a user with the PHP zero date, a garbled legacy value
		const rows: Record<string, unknown>[] = [
			{ name: "set" },
			{ unlockAt: null },
			{ unlockAt: "" },
			{ unlockAt: new Date(0) },
			{ unlockAt: new Date(-1000) },
			{ unlockAt: new Date(Number.NaN) },
			{ unlockAt: "0000-00-00 00:00:00" },
			{ unlockAt: 0 },
			{ unlockAt: { $date: "2019" } },
			{ unlockAt: true },
		];
		for (const row of rows) {
			expect(isoOrNull(row.unlockAt)).toBeNull();
			expect(dateOrNull(row.unlockAt)).toBeNull();
		}
	});
});
