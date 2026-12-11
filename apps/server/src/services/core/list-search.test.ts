import { describe, expect, test } from "bun:test";

import { allOf, rowWordsFilter, wordsFilter } from "./list-search";
import { numberHolds, numberWord } from "./list-search-number";

describe("numberWord", () => {
	test("digits with or without a leading #", () => {
		expect(numberWord("1042")).toBe("1042");
		expect(numberWord("#1042")).toBe("1042");
	});

	test("anything else is not a number word", () => {
		for (const word of ["", "#", "12a", "1.5", "##12", "-3", "a12"]) {
			expect(numberWord(word)).toBeNull();
		}
	});
});

describe("rowWordsFilter", () => {
	test("no words, no filter", () => {
		expect(rowWordsFilter([], { fields: ["subject"] })).toEqual({});
		expect(wordsFilter([], ["title"])).toEqual({});
	});

	test("each word in a field, a number word also in the number", () => {
		expect(
			rowWordsFilter(["gems", "#91"], {
				fields: ["subject", "category"],
				numberField: "number",
			})
		).toEqual({
			$and: [
				{
					$or: [
						{ subject: { $options: "i", $regex: "gems" } },
						{ category: { $options: "i", $regex: "gems" } },
					],
				},
				{
					$or: [
						{ subject: { $options: "i", $regex: "#91" } },
						{ category: { $options: "i", $regex: "#91" } },
						numberHolds("number", "91"),
					],
				},
			],
		});
	});

	test("a word naming players also matches their rows", () => {
		expect(
			rowWordsFilter(["medic", "spy"], {
				fields: ["title"],
				people: [["a", "b"], []],
				peopleFields: ["sourceId", "targetId"],
			})
		).toEqual({
			$and: [
				{
					$or: [
						{ title: { $options: "i", $regex: "medic" } },
						{ sourceId: { $in: ["a", "b"] } },
						{ targetId: { $in: ["a", "b"] } },
					],
				},
				{ $or: [{ title: { $options: "i", $regex: "spy" } }] },
			],
		});
	});

	test("regex characters are escaped", () => {
		expect(wordsFilter(["a.b*"], ["subject"])).toEqual({
			$and: [{ $or: [{ subject: { $options: "i", $regex: "a\\.b\\*" } }] }],
		});
	});

	test("a word nothing can hold matches no row", () => {
		expect(
			rowWordsFilter(["gems"], { fields: [], numberField: "number" })
		).toEqual({ $and: [{ _id: { $exists: false } }] });
	});
});

describe("allOf", () => {
	test("drops empty filters and joins the rest", () => {
		expect(allOf({}, {})).toEqual({});
		expect(allOf({ a: 1 }, {})).toEqual({ a: 1 });
		expect(allOf({ a: 1 }, { $and: [{ b: 2 }] })).toEqual({
			$and: [{ a: 1 }, { $and: [{ b: 2 }] }],
		});
	});
});
