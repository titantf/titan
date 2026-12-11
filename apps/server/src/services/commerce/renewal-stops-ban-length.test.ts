// Only a ban that outlasts the paid period stops the renewal (Terms, "Bans
// and suspensions"): a subscription is set to end when the ban is permanent
// or still in force at that subscription's period end; otherwise the player
// can sign in and cancel it, so nothing is sent to Polar. A later, longer ban
// re-opens the row; a later, shorter one does not shorten the ban in force.
import { beforeEach, describe, expect, test } from "bun:test";

import { RenewalStopModel } from "@hype/db";

import { runRenewalStops } from "./renewal-stop-run";
import {
	banAt,
	DAY,
	FakePolar,
	later,
	localSubscription,
	MINUTE,
	makeBanTarget,
	recordSubscription,
	resetRenewalFixtures,
	stopOf,
	subscriber,
} from "./renewal-stop-testing";
import { banOutlasts } from "./renewal-stops";
import { setupTestDb } from "./test-helpers";
import type { ObjectId } from "./types";

setupTestDb("renewal_stops_ban_length");

let polar: FakePolar;
beforeEach(async () => {
	polar = new FakePolar();
	await resetRenewalFixtures();
});

const run = (now: Date) => runRenewalStops({ gateway: polar, now });

const outcomesOf = async (userId: ObjectId) =>
	(await stopOf(userId))?.subscriptions.map((s) => s.outcome);

describe("banOutlasts", () => {
	const end = new Date("2027-01-10T00:00:00.000Z");
	test("permanent: always", () => {
		expect(banOutlasts(null, end)).toBe(true);
		expect(banOutlasts(null, null)).toBe(true);
	});
	test("timed: only when still in force at the period end", () => {
		expect(banOutlasts(later(end, 1), end)).toBe(true);
		expect(banOutlasts(end, end)).toBe(true);
		expect(banOutlasts(later(end, -1), end)).toBe(false);
	});
	test("timed with no known period end: not stopped", () => {
		expect(banOutlasts(end, null)).toBe(false);
		expect(banOutlasts(end, undefined)).toBe(false);
	});
});

describe("website bans", () => {
	test("a 3-day ban with a period ending in 10 days: no Polar write, still renewing", async () => {
		const now = new Date();
		const target = await subscriber(polar, {
			currentPeriodEnd: later(now, 10 * DAY),
		});
		await banAt(target, now, 3);
		expect(await run(now)).toMatchObject({ done: 1, failed: 0 });
		expect(polar.ends()).toEqual([]);
		expect(polar.get(target.sub.id)?.cancelAtPeriodEnd).toBe(false);
		expect((await localSubscription(target.sub.id))?.cancelAtPeriodEnd).toBe(
			false
		);
		const stop = await stopOf(target.userId);
		expect(stop?.status).toBe("done");
		expect(stop?.banEndsAt?.getTime()).toBe(later(now, 3 * DAY).getTime());
		expect(stop?.subscriptions).toEqual([
			{
				currentPeriodEnd: target.sub.currentPeriodEnd,
				outcome: "not_needed",
				polarSubscriptionId: target.sub.id,
			},
		]);
	});

	test("a permanent ban with a period ending in 10 days: set to end", async () => {
		const now = new Date();
		const target = await subscriber(polar, {
			currentPeriodEnd: later(now, 10 * DAY),
		});
		await banAt(target, now);
		await run(now);
		expect(polar.ends()).toEqual([`end:${target.sub.id}`]);
		expect((await stopOf(target.userId))?.banEndsAt).toBeNull();
		expect(await outcomesOf(target.userId)).toEqual(["set_to_end"]);
	});

	test("two subscriptions: only the one whose period ends inside the ban is set to end", async () => {
		const now = new Date();
		const target = await subscriber(polar, {
			currentPeriodEnd: later(now, 2 * DAY),
		});
		const lateOne = polar.add(target.userId, {
			currentPeriodEnd: later(now, 20 * DAY),
		});
		await banAt(target, now, 5);
		await run(now);
		expect(polar.ends()).toEqual([`end:${target.sub.id}`]);
		expect(polar.get(lateOne.id)?.cancelAtPeriodEnd).toBe(false);
		expect(await outcomesOf(target.userId)).toEqual([
			"set_to_end",
			"not_needed",
		]);
	});

	test("a later, longer ban re-opens the row and sets the subscription to end", async () => {
		const t0 = new Date();
		const target = await subscriber(polar, {
			currentPeriodEnd: later(t0, 10 * DAY),
		});
		await banAt(target, t0, 3);
		await run(t0);
		expect(polar.ends()).toEqual([]);
		const t1 = later(t0, MINUTE);
		await banAt(target, t1, 30);
		expect((await stopOf(target.userId))?.status).toBe("pending");
		await run(t1);
		expect(polar.ends()).toEqual([`end:${target.sub.id}`]);
		expect(await outcomesOf(target.userId)).toEqual(["set_to_end"]);
	});

	test("a later, shorter ban does not shorten the ban in force", async () => {
		const t0 = new Date();
		const target = await subscriber(polar, {
			currentPeriodEnd: later(t0, 10 * DAY),
		});
		await banAt(target, t0);
		polar.down = new Error("Polar 503");
		await run(t0);
		const t1 = later(t0, MINUTE);
		await banAt(target, t1, 1);
		expect((await stopOf(target.userId))?.banEndsAt).toBeNull();
		polar.down = null;
		await run(t1);
		expect(polar.get(target.sub.id)?.cancelAtPeriodEnd).toBe(true);
	});
});

describe("subscriptions only on record", () => {
	async function localOnly(currentPeriodEnd: Date | null) {
		const target = await makeBanTarget();
		const other = await makeBanTarget();
		// Polar has it under another customer, so the list does not show it.
		const sub = polar.add(other.userId, { currentPeriodEnd });
		await recordSubscription(target.userId, sub);
		return { ...target, sub };
	}

	test("judged by the period end on record: a ban that ends first sends nothing", async () => {
		const now = new Date();
		const target = await localOnly(later(now, 10 * DAY));
		await banAt(target, now, 3);
		await run(now);
		expect(polar.ends()).toEqual([]);
		expect(await outcomesOf(target.userId)).toEqual(["not_needed"]);
	});

	test("judged by the period end on record: a ban that outlasts it ends it", async () => {
		const now = new Date();
		const target = await localOnly(later(now, DAY));
		await banAt(target, now, 3);
		await run(now);
		expect(polar.ends()).toEqual([`end:${target.sub.id}`]);
	});

	test("no period end on record: a timed ban sends nothing", async () => {
		const now = new Date();
		const target = await localOnly(null);
		await banAt(target, now, 3);
		await run(now);
		expect(polar.ends()).toEqual([]);
		expect(await outcomesOf(target.userId)).toEqual(["not_needed"]);
	});
});

describe("backstop sweep", () => {
	test("records the user's ban end and applies the same rule", async () => {
		const now = new Date();
		const short = await makeBanTarget({
			banExpires: later(now, DAY),
			banned: true,
		});
		const shortSub = polar.add(short.userId);
		await recordSubscription(short.userId, shortSub);
		const forever = await makeBanTarget({ banExpires: null, banned: true });
		const foreverSub = polar.add(forever.userId);
		await recordSubscription(forever.userId, foreverSub);
		expect(await run(now)).toMatchObject({ backfilled: 2, done: 2 });
		expect(polar.ends()).toEqual([`end:${foreverSub.id}`]);
		expect(await outcomesOf(short.userId)).toEqual(["not_needed"]);
		expect(
			(await RenewalStopModel.findOne({ userId: short.userId }).lean())
				?.banEndsAt
		).toEqual(later(now, DAY));
	});
});
