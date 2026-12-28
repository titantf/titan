import { expect, test } from "bun:test";

import { fasterText } from "./mvm-record-rewards";

test("a time won is short, and in minutes and hours when it is long", () => {
	expect(
		[0.25, 0.9996, 12.4, 59.94, 59.96, 95, 120, 1286.8, 3599.7, 3725].map(
			fasterText
		)
	).toEqual([
		"0.25 s faster",
		"1 s faster",
		"12.4 s faster",
		"59.9 s faster",
		"1 min faster",
		"1 min 35 s faster",
		"2 min faster",
		"21 min 27 s faster",
		"1 h faster",
		"1 h 2 min faster",
	]);
});
