// What counts as a found pet (#2592). Pure: no database.
//
// Run: bun test src/services/inventory/pets/finds.test.ts
import { describe, expect, test } from "bun:test";
import { mongoose } from "@hype/db";

import { type FindEntry, petFinds } from "./finds";

const ANN = new mongoose.Types.ObjectId();
const BOB = new mongoose.Types.ObjectId();
const CAT = new mongoose.Types.ObjectId();
const SEAL = new mongoose.Types.ObjectId();

const entry = (
	event: string,
	holderId: FindEntry["holderId"],
	serial = 1
): FindEntry => ({ event, holderId, itemId: SEAL, serial });

const finders = (...entries: FindEntry[]) =>
	petFinds(entries).map(({ userId }) => userId);

describe("a pet is found by", () => {
	test("everyone who had it, once each", () => {
		expect(
			finders(
				entry("created", ANN),
				entry("traded", BOB),
				entry("traded", ANN),
				entry("traded", CAT)
			)
		).toEqual([String(ANN), String(BOB), String(CAT)]);
	});

	test("nobody when it never had an owner", () => {
		expect(finders(entry("created", null))).toEqual([]);
	});

	test("the player who wrapped it, not the one with the closed present", () => {
		const present = [
			entry("created", ANN),
			entry("wrapped", ANN),
			entry("traded", BOB),
		];
		expect(finders(...present)).toEqual([String(ANN)]);
		expect(finders(...present, entry("unwrapped", BOB))).toEqual([
			String(ANN),
			String(BOB),
		]);
		// Passed on closed: only the last one looked inside.
		expect(
			finders(...present, entry("traded", CAT), entry("unwrapped", CAT))
		).toEqual([String(ANN), String(CAT)]);
	});

	test("the owner of each copy: a present hides only itself", () => {
		expect(
			finders(
				entry("created", ANN, 1),
				entry("wrapped", ANN, 1),
				entry("created", BOB, 2),
				entry("traded", CAT, 1),
				entry("traded", CAT, 2)
			)
		).toEqual([String(ANN), String(BOB), String(CAT)]);
	});
});
