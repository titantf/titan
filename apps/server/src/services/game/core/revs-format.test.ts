// Rev strings (./revs.ts): `<10-digit seconds><6-digit increment>` from a
// cluster time, or from the wall clock when there is none.
import { describe, expect, test } from "bun:test";

import { mongoose } from "@hype/db";

import { revFromDate, revFromTimestamp, ZERO_REV } from "./revs";

describe("revFromTimestamp", () => {
	test("reads a BSON Timestamp and the plain { t, i } / { high, low } shapes", () => {
		const bson = new mongoose.mongo.Timestamp({ i: 7, t: 1_700_000_000 });
		expect(revFromTimestamp(bson)).toBe("1700000000000007");
		expect(revFromTimestamp({ i: 12, t: 42 })).toBe("0000000042000012");
		expect(revFromTimestamp({ high: 42, low: 3 })).toBe("0000000042000003");
	});

	test("caps the increment at six digits", () => {
		expect(revFromTimestamp({ i: 5_000_000, t: 1 })).toBe("0000000001999999");
	});

	test("is null for anything else", () => {
		expect(revFromTimestamp(null)).toBeNull();
		expect(revFromTimestamp("1")).toBeNull();
		expect(revFromTimestamp({ t: 1 })).toBeNull();
	});
});

describe("revFromDate", () => {
	test("whole seconds with a zero increment, comparable with cluster revs", () => {
		const rev = revFromDate(new Date(1_700_000_000_999));
		expect(rev).toBe("1700000000000000");
		expect(rev.length).toBe(ZERO_REV.length);
		expect(rev < (revFromTimestamp({ i: 1, t: 1_700_000_000 }) ?? "")).toBe(
			true
		);
	});
});
