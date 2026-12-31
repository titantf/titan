// Which changes would replace a value the writer never saw, and what the
// refusal says.
import { expect, test } from "bun:test";

import {
	changedMeanwhileText,
	nowText,
	sameValue,
	unseenOf,
} from "./unseen-changes";

const count = { after: 8, before: 10, field: "count" };

test("only a stored value the writer did not see is named", () => {
	expect(unseenOf([count], { count: 10 })).toEqual([]);
	expect(unseenOf([count], { count: 6 })).toEqual([count]);
	// Not named by the request: not checked.
	expect(unseenOf([count], {})).toEqual([]);
});

test("a stored null is a value like any other", () => {
	const floor = { after: 5, before: 9, field: "gemFloor" };
	expect(unseenOf([floor], { gemFloor: null })).toEqual([floor]);
});

test("the order of a list is no difference", () => {
	expect(sameValue(["Rare", "Lost"], ["Lost", "Rare"])).toBe(true);
	expect(sameValue(["Rare"], ["Lost", "Rare"])).toBe(false);
});

test("the refusal says what is stored now; a long value is only named", () => {
	const now = [nowText("Price", "7.00"), nowText("Text", "x".repeat(41))];
	expect(changedMeanwhileText("This changed", now)).toStartWith(
		"This changed: Price is now 7.00, Text is different now. Nothing was saved."
	);
});
