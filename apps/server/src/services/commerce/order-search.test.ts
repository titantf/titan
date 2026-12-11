import { describe, expect, test } from "bun:test";

import { numberHolds } from "../core/list-search-number";
import { orderWordsFilter } from "./order-search";

describe("orderWordsFilter", () => {
	test("no words, no filter", () => {
		expect(orderWordsFilter([])).toEqual({});
	});

	test("a word becomes the types and statuses whose text holds it", () => {
		expect(orderWordsFilter(["refined"])).toEqual({
			$and: [
				{
					$or: [
						{
							type: { $in: ["Buy Gems", "Buy Refined", "Withdraw Gems"] },
						},
					],
				},
			],
		});
		expect(orderWordsFilter(["pay"])).toEqual({
			$and: [{ $or: [{ status: { $in: ["awaiting_payment"] } }] }],
		});
	});

	test("part of a word counts, in types and statuses alike", () => {
		expect(orderWordsFilter(["ed"])).toEqual({
			$and: [
				{
					$or: [
						{
							type: {
								$in: [
									"Buy Credits",
									"Buy Gems",
									"Buy Refined",
									"Sell Gems",
									"Withdraw Gems",
								],
							},
						},
						{ status: { $in: ["delivered", "failed", "refunded"] } },
					],
				},
			],
		});
	});

	test("a number word matches the order number", () => {
		expect(orderWordsFilter(["#1042"])).toEqual({
			$and: [{ $or: [numberHolds("legacyId", "1042")] }],
		});
	});

	test("a word nothing holds matches no order", () => {
		expect(orderWordsFilter(["gems", ".*"])).toEqual({
			$and: [
				{
					$or: [
						{
							type: { $in: ["Buy Gems", "Sell Gems", "Withdraw Gems"] },
						},
					],
				},
				{ _id: { $exists: false } },
			],
		});
	});
});
