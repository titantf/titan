// How many rebirths a confirm does (#4587): one, some, all, more than the XP
// pays for, no number at all, and the same confirm twice.
import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import { REBIRTH_PATH } from "@hype/contracts/rebirth";
import { rebirthResultSchema } from "@hype/contracts/rebirth-schema";
import {
	call,
	chestsOf,
	confirm,
	errorOf,
	makePlayer,
	profileOf,
	RebirthModel,
	setupRebirthRoutes,
	status,
	xpForLevel,
} from "./rebirth.fixtures";

setupRebirthRoutes();

/** Pays for four rebirths. */
const FOUR = xpForLevel(1200);

describe("how many rebirths", () => {
	test.each([
		[1, { boost: 1.5, level: 1073, spentXp: 2_525_000 }],
		[3, { boost: 2.5, level: 596, spentXp: 12_075_000 }],
		[4, { boost: 3, level: 245, spentXp: 19_100_000 }],
	])("%i of the four the XP pays for", async (count, after) => {
		const player = await makePlayer(FOUR);
		const answer = await confirm(player, 0, count);
		expect(answer.rebirth).toMatchObject({
			boost: after.boost,
			chests: count,
			from: 0,
			levelAfter: after.level,
			spentXp: after.spentXp,
			to: count,
		});
		expect(answer.status).toMatchObject({ count, level: after.level });
		expect(answer.status.badges.filter((b) => b.earnedAt)).toHaveLength(count);
		expect(answer.status.plan?.to ?? count).toBe(4);
		expect(await chestsOf(player)).toBe(count);
	});

	test("one at a time ends where all at once does", async () => {
		const player = await makePlayer(FOUR);
		await confirm(player, 0, 1);
		await confirm(player, 1, 2);
		const { status: after } = await confirm(player, 3, 1);
		expect(after).toMatchObject({ count: 4, level: 245, plan: null });
		expect((await profileOf(player))?.rebirth?.spentXp).toBe(19_100_000);
		expect(await chestsOf(player)).toBe(4);
	});

	test("no number, from an older client, is one rebirth", async () => {
		const player = await makePlayer(FOUR);
		const { rebirth } = await confirm(player, 0);
		expect(rebirth).toMatchObject({ chests: 1, from: 0, to: 1 });
		expect(await chestsOf(player)).toBe(1);
	});

	test("more than the XP pays for is refused and does nothing", async () => {
		const player = await makePlayer(FOUR);
		const before = await status(player);
		const res = await call("POST", player, { count: 5, from: 0 });
		expect(res.status).toBe(409);
		expect(await errorOf(res)).toMatchObject({
			code: "REBIRTH_CHANGED",
			message: "Your XP pays for 4 rebirths, not 5. Nothing changed.",
		});
		expect(await status(player)).toEqual(before);
		expect(await chestsOf(player)).toBe(0);
		expect(await RebirthModel.countDocuments({ userId: player.id })).toBe(0);
	});

	test("the number is a whole one from 1 up", async () => {
		const player = await makePlayer(FOUR);
		const answers = await Promise.all(
			[0, -1, 1.5, "2", null].map((count) =>
				call("POST", player, { count, from: 0 })
			)
		);
		expect(answers.map((res) => res.status)).toEqual([400, 400, 400, 400, 400]);
		expect((await profileOf(player))?.rebirth).toBeUndefined();
	});
});

describe("a double tap", () => {
	test("two at the same moment do the number once", async () => {
		const player = await makePlayer(FOUR);
		const pair = await Promise.all(
			[randomUUID(), randomUUID()].map((key) =>
				call("POST", player, { count: 2, from: 0 }, REBIRTH_PATH, {
					"idempotency-key": key,
				})
			)
		);
		expect(pair.map((r) => r.status)).toEqual([200, 200]);
		const [a, b] = await Promise.all(
			pair.map(async (r) => rebirthResultSchema.parse(await r.json()))
		);
		expect(a?.rebirth).toEqual(b?.rebirth as never);
		expect((await profileOf(player))?.rebirth?.count).toBe(2);
		expect(await chestsOf(player)).toBe(2);
	});

	test("a second one with another number changes nothing", async () => {
		const player = await makePlayer(FOUR);
		const first = await confirm(player, 0, 1);
		const again = await confirm(player, 0, 4);
		expect(again.rebirth).toEqual(first.rebirth);
		expect((await profileOf(player))?.rebirth?.count).toBe(1);
		expect(await chestsOf(player)).toBe(1);
	});
});
