// The shared cursor helpers: what a list hands out works, anything else is
// `400 INVALID_CURSOR`, never a database error or the first page again (#4177).
import { describe, expect, test } from "bun:test";
import { Types } from "mongoose";

import {
	cursorFilter,
	cursorRange,
	decodeCursor,
	encodeCursor,
	InvalidCursorError,
} from "./pagination";

const ID = "0123456789abcdef01234567";
const id = new Types.ObjectId(ID);
const AT = new Date("2026-12-09T00:42:00.000Z");
const packed = (payload: unknown) =>
	Buffer.from(JSON.stringify(payload)).toString("base64url");

describe("a cursor of our own", () => {
	test("comes back as it went in", () => {
		for (const value of [AT, 0, -12, 1234.5, ID]) {
			expect(decodeCursor(encodeCursor(value, ID))).toEqual({ id: ID, value });
		}
	});

	test("starts after its row, on a date, a number and the id", () => {
		expect(cursorFilter(encodeCursor(AT, ID), "createdAt")).toEqual({
			$or: [{ createdAt: { $lt: AT } }, { _id: { $lt: id }, createdAt: AT }],
		});
		expect(cursorFilter(encodeCursor(7, ID), "number", 1)).toEqual({
			$or: [{ number: { $gt: 7 } }, { _id: { $gt: id }, number: 7 }],
		});
		expect(cursorFilter(encodeCursor(ID, ID))).toEqual({ _id: { $lt: id } });
		expect(cursorRange(encodeCursor(AT, ID), "createdAt")).toEqual({
			createdAt: { $lte: AT },
		});
	});

	test("none is the first page", () => {
		expect(cursorFilter(undefined, "createdAt")).toEqual({});
		expect(cursorFilter("", "createdAt")).toEqual({});
		expect(cursorRange(null, "createdAt")).toEqual({});
	});
});

describe("a cursor that is not ours is refused", () => {
	const bad = {
		"a date that is none": packed({ d: 1, id: ID, v: "nope" }),
		"a number no date reaches": packed({ id: ID, v: 1e20 }),
		"no id": packed({ v: 1 }),
		"text on a date or number": packed({ id: ID, v: "nope" }),
		"text that is no cursor": "@@@",
	};
	for (const [name, cursor] of Object.entries(bad)) {
		test(name, () => {
			expect(() => cursorFilter(cursor, "createdAt")).toThrow(
				InvalidCursorError
			);
			expect(() => cursorRange(cursor, "createdAt")).toThrow(
				InvalidCursorError
			);
		});
	}
});
