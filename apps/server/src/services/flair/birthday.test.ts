// Birthday hats: one per player and year, source "birthday", kept, wearable;
// a year without a hat gives nothing; two calls at once write one row.
import { describe, expect, test } from "bun:test";
import { FlairUnlockModel } from "@hype/db";

import { makeUser, profileOf, setupTestDb } from "../commerce/test-helpers";
import { giveBirthdayHat } from "./birthday";
import { equipFlair } from "./flair";
import { ownsFlair } from "./ownership";

setupTestDb("flair-birthday");

const steamOf = async () => (await profileOf(await makeUser()))?.steamId ?? "";

describe("birthday hats", () => {
	test("the year's hat is given once and can be worn", async () => {
		const steamId = await steamOf();
		expect(await giveBirthdayHat(steamId, 2026)).toEqual({
			isNew: true,
			itemId: "hat-birthday-2026",
		});
		expect(await giveBirthdayHat(steamId, 2026)).toEqual({
			isNew: false,
			itemId: "hat-birthday-2026",
		});
		const rows = await FlairUnlockModel.find({ steamId }).lean();
		expect(rows).toHaveLength(1);
		expect(rows[0]?.source).toBe("birthday");
		expect(await ownsFlair(steamId, "hat-birthday-2026")).toBe(true);
		await equipFlair(steamId, "hat", "hat-birthday-2026");
	});

	test("each birthday adds that year's hat; earlier ones are kept", async () => {
		const steamId = await steamOf();
		await giveBirthdayHat(steamId, 2026);
		await giveBirthdayHat(steamId, 2027);
		const ids = (await FlairUnlockModel.find({ steamId }).lean())
			.map((r) => r.itemId)
			.sort();
		expect(ids).toEqual(["hat-birthday-2026", "hat-birthday-2027"]);
	});

	test("a year without a hat, or no player, gives nothing", async () => {
		const steamId = await steamOf();
		expect(await giveBirthdayHat(steamId, 2099)).toBeNull();
		expect(await giveBirthdayHat("", 2026)).toBeNull();
		expect(await FlairUnlockModel.countDocuments({ steamId })).toBe(0);
	});

	test("two calls at once write one row", async () => {
		const steamId = await steamOf();
		await Promise.all([
			giveBirthdayHat(steamId, 2028),
			giveBirthdayHat(steamId, 2028),
		]);
		expect(await FlairUnlockModel.countDocuments({ steamId })).toBe(1);
	});
});
