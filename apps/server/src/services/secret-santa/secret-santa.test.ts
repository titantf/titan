// Secret Santa: the schedule, the cycle and eligibility. Sign-up is in
// secret-santa-signup.test.ts, matching in secret-santa-matching.test.ts,
// gifts in secret-santa-gifts.test.ts, the deadline in
// secret-santa-deadline.test.ts, delivery and cancel in
// secret-santa-delivery.test.ts, HTTP in routes/secret-santa*.routes.test.ts.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	defaultSantaSchedule,
	SANTA_SCHEDULE_KEYS,
	santaStageAt,
} from "@hype/contracts/secret-santa";
import { BanModel, SecretSantaBanModel } from "@hype/db";

import { calculateLevel } from "../core/level";
import { SANTA_MIN_ITEM_VALUE_CENTS } from "./common";
import { checkEligibility } from "./entries";
import { buildCycle, cyclePairs, relinkCycle } from "./matching";
import { planScheduleEdit, stageOf } from "./schedule";
import {
	codeOf,
	dec,
	GOOD_SCORE,
	makeEvent,
	makePlayer,
	setupSantaDb,
	wipe,
} from "./test-helpers";

setupSantaDb();
beforeEach(wipe);

describe("schedule", () => {
	test("default 2026 schedule: every boundary at 00:00 UTC, in order", () => {
		const s = defaultSantaSchedule(2026);
		expect(s.signupOpensAt).toBe("2026-12-01T00:00:00.000Z");
		expect(s.signupClosesAt).toBe("2026-12-11T00:00:00.000Z");
		expect(s.confirmClosesAt).toBe("2026-12-12T00:00:00.000Z");
		expect(s.giftDeadlineAt).toBe("2026-12-21T00:00:00.000Z");
		expect(s.finalAt).toBe("2026-12-23T00:00:00.000Z");
		expect(s.opensAt).toBe("2026-12-25T00:00:00.000Z");
		expect(s.deliverAt).toBe("2027-01-24T00:00:00.000Z");
		const times = SANTA_SCHEDULE_KEYS.map((k) => Date.parse(s[k]));
		expect([...times].sort((a, b) => a - b)).toEqual(times);
	});

	test("a boundary belongs to the stage that starts at it", () => {
		const s = defaultSantaSchedule(2026);
		const at = (iso: string, shift = 0) =>
			santaStageAt(s, Date.parse(iso) + shift);
		expect(at(s.signupOpensAt, -1)).toBe("upcoming");
		expect(at(s.signupOpensAt)).toBe("signup");
		expect(at(s.signupClosesAt, -1)).toBe("signup");
		expect(at(s.signupClosesAt)).toBe("confirm");
		expect(at(s.confirmClosesAt, -1)).toBe("confirm");
		expect(at(s.confirmClosesAt)).toBe("wrap");
		expect(at(s.giftDeadlineAt, -1)).toBe("wrap");
		expect(at(s.giftDeadlineAt)).toBe("final");
		expect(at(s.finalAt)).toBe("waiting");
		expect(at(s.opensAt)).toBe("open");
		expect(at(s.deliverAt)).toBe("done");
	});

	test("the default minimum is derived from the exchange rate: 900 gems at 30 cents", () => {
		expect(SANTA_MIN_ITEM_VALUE_CENTS).toBe(27_000);
	});

	test("staff edits: a passed time is fixed, a new time must be ahead and in order", async () => {
		const event = await makeEvent();
		const now = dec(11, 12);
		const plan = (patch: Parameters<typeof planScheduleEdit>[1]) => () =>
			Promise.resolve(planScheduleEdit(event, patch, now));
		// Sign-ups closed on 11 Dec 00:00: that time has passed.
		expect(await codeOf(plan({ signupClosesAt: dec(14) }))).toBe(
			"STAGE_STARTED"
		);
		// Confirmation is running; its end is ahead and can move, but not into the past.
		expect(await codeOf(plan({ confirmClosesAt: dec(11, 6) }))).toBe(
			"STAGE_IN_PAST"
		);
		// Order: the gift deadline cannot come before confirmation closes.
		expect(await codeOf(plan({ giftDeadlineAt: dec(11, 18) }))).toBe(
			"SCHEDULE_ORDER"
		);
		// At least one hour between two stages.
		expect(
			await codeOf(
				plan({ confirmClosesAt: dec(13), giftDeadlineAt: dec(13, 0, 30) })
			)
		).toBe("SCHEDULE_ORDER");
		const ok = planScheduleEdit(event, { confirmClosesAt: dec(13) }, now);
		expect(ok.changes.map((c) => c.key)).toEqual(["confirmClosesAt"]);
		expect(ok.next.confirmClosesAt.toISOString()).toBe(
			"2026-12-13T00:00:00.000Z"
		);
		expect(stageOf({ ...event, ...ok.next }, dec(12, 12))).toBe("confirm");
	});
});

describe("cycle", () => {
	const ids = (n: number) =>
		Array.from({ length: n }, (_, i) => `u${String(i).padStart(3, "0")}`);

	test("one single cycle: nobody draws themselves, everyone gives and receives once", () => {
		for (let n = 3; n <= 40; n += 1) {
			const order = buildCycle(ids(n), `seed-${n}`, 2026);
			expect([...order].sort()).toEqual(ids(n));
			const pairs = cyclePairs(order);
			const next = new Map(pairs.map((p) => [p.santa, p.recipient]));
			expect(pairs.every((p) => p.santa !== p.recipient)).toBe(true);
			expect(new Set(pairs.map((p) => p.recipient)).size).toBe(n);
			// Following the links from one player visits all of them before returning.
			let at = order[0] as string;
			const seen = new Set<string>();
			while (!seen.has(at)) {
				seen.add(at);
				at = next.get(at) as string;
			}
			expect(seen.size).toBe(n);
		}
	});

	test("the seed decides the draw: same seed same cycle, input order does not matter", () => {
		const a = buildCycle(ids(12), "seed-a", 2026);
		expect(buildCycle([...ids(12)].reverse(), "seed-a", 2026)).toEqual(a);
		expect(buildCycle(ids(12), "seed-b", 2026)).not.toEqual(a);
	});

	test("re-link keeps the order and skips players who gave nothing", () => {
		const order = ["a", "b", "c", "d", "e"];
		expect(relinkCycle(order, new Set(["a", "c", "d"]))).toEqual({
			pairs: [
				{ recipient: "c", santa: "a" },
				{ recipient: "d", santa: "c" },
				{ recipient: "a", santa: "d" },
			],
			solo: null,
		});
		expect(relinkCycle(order, new Set(["b"]))).toEqual({
			pairs: [],
			solo: "b",
		});
		expect(relinkCycle(order, new Set())).toEqual({ pairs: [], solo: null });
		expect(relinkCycle(order, new Set(["b", "e"])).pairs).toEqual([
			{ recipient: "e", santa: "b" },
			{ recipient: "b", santa: "e" },
		]);
	});
});

describe("eligibility", () => {
	test("level 10 is 10 000 XP on the level curve", () => {
		expect(calculateLevel(9999)).toBe(9);
		expect(calculateLevel(10_000)).toBe(10);
	});

	test("says exactly what is missing", async () => {
		const fresh = await makePlayer({ hours: 3, score: 6200 });
		expect(await checkEligibility(fresh, 6200, dec(2))).toEqual({
			eligible: false,
			missing: [
				{ code: "LEVEL", have: 6, need: 10 },
				{ code: "HOURS", have: 3, need: 10 },
			],
		});
		const ok = await makePlayer();
		expect(await checkEligibility(ok, GOOD_SCORE, dec(2))).toEqual({
			eligible: true,
			missing: [],
		});
	});

	test("a site ban and a Secret Santa ban both block; a lifted or expired one does not", async () => {
		const event = await makeEvent();
		const banned = await makePlayer();
		await BanModel.create({
			expiresAt: dec(30),
			permanent: false,
			reason: "test",
			steamId: banned.steamId,
		});
		expect(
			(await checkEligibility(banned, GOOD_SCORE, dec(2))).missing
		).toEqual([{ code: "BANNED" }]);
		const grinch = await makePlayer();
		const ban = await SecretSantaBanModel.create({
			eventId: event._id,
			expiresAt: new Date(Date.UTC(2028, 11, 21)),
			steamId: grinch.steamId,
			userId: grinch.userId,
			year: 2025,
		});
		expect(
			(await checkEligibility(grinch, GOOD_SCORE, dec(2))).missing
		).toEqual([{ code: "GRINCH_BAN", until: "2028-12-21T00:00:00.000Z" }]);
		expect(
			(
				await checkEligibility(
					grinch,
					GOOD_SCORE,
					new Date(Date.UTC(2028, 11, 22))
				)
			).eligible
		).toBe(true);
		await SecretSantaBanModel.updateOne({ _id: ban._id }, { liftedAt: dec(1) });
		expect((await checkEligibility(grinch, GOOD_SCORE, dec(2))).eligible).toBe(
			true
		);
	});
});
