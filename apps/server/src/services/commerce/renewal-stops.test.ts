// A ban stops renewals (Terms, "Bans and suspensions"): the ban is written
// first and never depends on Polar; the subscription is then set to end at
// the period end (no revoke, no refund), retried while Polar is down, safe to
// run twice; an unban does not resubscribe.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	BanModel,
	PlusSubscriptionModel,
	ProfileModel,
	RenewalStopModel,
	UserModel,
} from "@hype/db";

import { unbanFromWebsite } from "../admin/bans";
import { runRenewalStops } from "./renewal-stop-run";
import {
	banAt,
	FakePolar,
	later,
	localSubscription,
	MINUTE,
	makeBanTarget,
	recordSubscription,
	resetRenewalFixtures,
	STAFF,
	stopOf,
	subscriber as subscriberOf,
} from "./renewal-stop-testing";
import {
	RENEWAL_STOP_LEASE_MS,
	RENEWAL_STOP_RETRY_BASE_MS,
} from "./renewal-stops";
import { setupTestDb } from "./test-helpers";

setupTestDb("renewal_stops");

let polar: FakePolar;
beforeEach(async () => {
	polar = new FakePolar();
	await resetRenewalFixtures();
});

const subscriber = () => subscriberOf(polar);

const run = (now: Date) => runRenewalStops({ gateway: polar, now });

describe("the ban comes first", () => {
	test("the ban commits with a pending stop and makes no Polar call", async () => {
		const target = await subscriber();
		const now = new Date();
		const { banId } = await banAt(target, now);
		expect(polar.calls).toEqual([]);
		expect(await BanModel.countDocuments({ steamId: target.steamId })).toBe(1);
		expect((await UserModel.findById(target.userId).lean())?.banned).toBe(true);
		const stop = await stopOf(target.userId);
		expect(stop).toMatchObject({
			attempts: 0,
			reason: "ban",
			status: "pending",
		});
		expect(String(stop?.banId)).toBe(banId);
		expect(stop?.nextAttemptAt.getTime()).toBe(now.getTime());
	});

	test("Polar down: the ban stands, the stop retries with back-off and then succeeds", async () => {
		const target = await subscriber();
		const t0 = new Date();
		await banAt(target, t0);
		polar.down = new Error("Polar 503 Service Unavailable");

		const first = await run(t0);
		expect(first).toMatchObject({ done: 0, failed: 1 });
		let stop = await stopOf(target.userId);
		expect(stop?.status).toBe("pending");
		expect(stop?.attempts).toBe(1);
		expect(stop?.lastError).toContain("Polar 503");
		expect(stop?.nextAttemptAt.getTime()).toBe(
			t0.getTime() + RENEWAL_STOP_RETRY_BASE_MS
		);
		// The ban is untouched by the failure.
		expect((await UserModel.findById(target.userId).lean())?.banned).toBe(true);
		expect(await BanModel.countDocuments({ steamId: target.steamId })).toBe(1);

		// Not due before the back-off ends.
		const early = await run(later(t0, 30_000));
		expect(early).toMatchObject({ done: 0, failed: 0 });

		// Second failure doubles the wait.
		const t1 = later(t0, MINUTE);
		await run(t1);
		stop = await stopOf(target.userId);
		expect(stop?.attempts).toBe(2);
		expect(stop?.nextAttemptAt.getTime()).toBe(t1.getTime() + 2 * MINUTE);

		polar.down = null;
		const t2 = later(t1, 2 * MINUTE);
		expect(await run(t2)).toMatchObject({ done: 1, failed: 0 });
		stop = await stopOf(target.userId);
		expect(stop?.status).toBe("done");
		expect(stop?.lastError ?? null).toBeNull();
		expect(stop?.subscriptions).toEqual([
			{
				currentPeriodEnd: target.sub.currentPeriodEnd,
				outcome: "set_to_end",
				polarSubscriptionId: target.sub.id,
			},
		]);
		expect(polar.get(target.sub.id)?.cancelAtPeriodEnd).toBe(true);
		expect((await localSubscription(target.sub.id))?.cancelAtPeriodEnd).toBe(
			true
		);
	});

	test("a row that keeps failing is reported as stuck, and is never dropped", async () => {
		const target = await subscriber();
		let now = new Date();
		await banAt(target, now);
		polar.down = new Error("connect ECONNREFUSED");
		let stuck = 0;
		for (let attempt = 1; attempt <= 8; attempt += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each attempt follows the previous back-off
			const summary = await run(now);
			expect(summary.failed).toBe(1);
			stuck = summary.stuck.length;
			const stop = await stopOf(target.userId);
			now = stop?.nextAttemptAt ?? now;
		}
		expect(stuck).toBe(1);
		const stop = await stopOf(target.userId);
		expect(stop?.status).toBe("pending");
		expect(stop?.attempts).toBe(8);
	});

	test("a run that dies after its claim is retried once the lease ends", async () => {
		const target = await subscriber();
		const t0 = new Date();
		await banAt(target, t0);
		// The claim moved the due time by the lease; simulate the run dying there.
		await RenewalStopModel.updateOne(
			{ userId: target.userId },
			{
				$inc: { attempts: 1 },
				$set: { nextAttemptAt: later(t0, RENEWAL_STOP_LEASE_MS) },
			}
		);
		expect(await run(later(t0, MINUTE))).toMatchObject({ done: 0 });
		expect(await run(later(t0, RENEWAL_STOP_LEASE_MS))).toMatchObject({
			done: 1,
		});
		expect(polar.ends()).toEqual([`end:${target.sub.id}`]);
	});
});

describe("ending at the period end", () => {
	test("never revokes or refunds: Titan+ time stays, only cancel-at-period-end is sent", async () => {
		const target = await subscriber();
		const plusUntil = new Date(Date.now() + 25 * 86_400_000);
		await ProfileModel.create({
			name: "renewal",
			plusUntil,
			steamId: target.steamId,
			userId: target.userId,
		});
		const now = new Date();
		await banAt(target, now);
		await run(now);
		expect(polar.calls).toEqual([
			`list:${target.userId}`,
			`end:${target.sub.id}`,
		]);
		const sub = polar.get(target.sub.id);
		expect(sub?.status).toBe("active");
		expect(sub?.cancelAtPeriodEnd).toBe(true);
		const profile = await ProfileModel.findOne({
			userId: target.userId,
		}).lean();
		expect(profile?.plusUntil?.getTime()).toBe(plusUntil.getTime());
	});

	test("already cancelled: nothing is sent, the stop is done", async () => {
		const target = await makeBanTarget();
		const sub = polar.add(target.userId, { cancelAtPeriodEnd: true });
		const now = new Date();
		await banAt(target, now);
		expect(await run(now)).toMatchObject({ done: 1, failed: 0 });
		expect(polar.ends()).toEqual([]);
		expect((await stopOf(target.userId))?.subscriptions).toEqual([
			{
				currentPeriodEnd: sub.currentPeriodEnd,
				outcome: "already_ending",
				polarSubscriptionId: sub.id,
			},
		]);
	});

	test("cancelled at Polar but still renewing on record: Polar's answer wins", async () => {
		const target = await makeBanTarget();
		const sub = polar.add(target.userId, { cancelAtPeriodEnd: true });
		await recordSubscription(target.userId, {
			...sub,
			cancelAtPeriodEnd: false,
		});
		const now = new Date();
		await banAt(target, now);
		await run(now);
		expect(polar.ends()).toEqual([]);
		expect((await localSubscription(sub.id))?.cancelAtPeriodEnd).toBe(true);
	});

	test("no subscription: the stop is done with nothing to end", async () => {
		const target = await makeBanTarget();
		const now = new Date();
		await banAt(target, now);
		expect(await run(now)).toMatchObject({ done: 1, failed: 0 });
		const stop = await stopOf(target.userId);
		expect(stop?.status).toBe("done");
		expect(stop?.subscriptions).toEqual([]);
		expect(polar.ends()).toEqual([]);
	});

	test("a subscription on record that Polar does not list is ended by id", async () => {
		const target = await makeBanTarget();
		const other = await makeBanTarget();
		// Polar has it under another customer; our webhook row says it is this player's.
		const sub = polar.add(other.userId);
		await recordSubscription(target.userId, sub);
		const now = new Date();
		await banAt(target, now);
		await run(now);
		expect(polar.ends()).toEqual([`end:${sub.id}`]);
		expect(polar.get(sub.id)?.cancelAtPeriodEnd).toBe(true);
	});

	test("a subscription whose last payment was refused is ended too", async () => {
		// Polar does not list it as active, but renews it once the card works.
		const target = await subscriberOf(polar, { status: "past_due" });
		await PlusSubscriptionModel.updateOne(
			{ polarSubscriptionId: target.sub.id },
			{ $set: { status: "past_due" } }
		);
		const now = new Date();
		await banAt(target, now);
		expect(await run(now)).toMatchObject({ done: 1, failed: 0 });
		expect(polar.ends()).toEqual([`end:${target.sub.id}`]);
		expect(polar.get(target.sub.id)?.cancelAtPeriodEnd).toBe(true);
		expect((await stopOf(target.userId))?.subscriptions).toEqual([
			{
				currentPeriodEnd: target.sub.currentPeriodEnd,
				outcome: "set_to_end",
				polarSubscriptionId: target.sub.id,
			},
		]);
	});

	test("a subscription Polar no longer knows is recorded as gone", async () => {
		const target = await makeBanTarget();
		await recordSubscription(target.userId, {
			cancelAtPeriodEnd: false,
			currentPeriodEnd: new Date(),
			id: "sub_deleted",
		});
		const now = new Date();
		await banAt(target, now);
		await run(now);
		expect((await stopOf(target.userId))?.subscriptions).toEqual([
			{
				currentPeriodEnd: null,
				outcome: "gone",
				polarSubscriptionId: "sub_deleted",
			},
		]);
	});

	test("one of two subscriptions fails: the row retries and the retry ends only the rest", async () => {
		const target = await subscriber();
		const second = polar.add(target.userId);
		polar.failEnd.add(second.id);
		const t0 = new Date();
		await banAt(target, t0);
		expect(await run(t0)).toMatchObject({ failed: 1 });
		polar.failEnd.clear();
		await run(later(t0, MINUTE));
		expect(polar.ends()).toEqual([
			`end:${target.sub.id}`,
			`end:${second.id}`,
			`end:${second.id}`,
		]);
		const outcomes = (await stopOf(target.userId))?.subscriptions.map(
			(s) => s.outcome
		);
		expect(outcomes).toEqual(["already_ending", "set_to_end"]);
	});
});

describe("safe to run twice", () => {
	test("a second run, and two runs at once, send one cancel only", async () => {
		const target = await subscriber();
		const now = new Date();
		await banAt(target, now);
		await Promise.all([run(now), run(now)]);
		await run(later(now, MINUTE));
		expect(polar.ends()).toEqual([`end:${target.sub.id}`]);
		expect(
			await RenewalStopModel.countDocuments({ userId: target.userId })
		).toBe(1);
	});

	test("a second ban re-checks Polar and changes nothing", async () => {
		const target = await subscriber();
		const t0 = new Date();
		await banAt(target, t0);
		await run(t0);
		const t1 = later(t0, MINUTE);
		await banAt(target, t1);
		const stop = await stopOf(target.userId);
		expect(stop?.status).toBe("pending");
		expect(await run(t1)).toMatchObject({ done: 1 });
		expect(polar.ends()).toEqual([`end:${target.sub.id}`]);
		expect((await stopOf(target.userId))?.subscriptions[0]?.outcome).toBe(
			"already_ending"
		);
	});
});

describe("an unban does not resubscribe", () => {
	test("after the stop: the subscription stays set to end, no Polar call", async () => {
		const target = await subscriber();
		const now = new Date();
		await banAt(target, now);
		await run(now);
		const callsBefore = polar.calls.length;
		await unbanFromWebsite(
			STAFF,
			{
				reason: "Appeal accepted",
				target: { id: target.userId, label: "player", steamId: target.steamId },
			},
			later(now, MINUTE)
		);
		await run(later(now, 2 * MINUTE));
		expect(polar.calls.length).toBe(callsBefore);
		expect(polar.get(target.sub.id)?.cancelAtPeriodEnd).toBe(true);
		expect((await localSubscription(target.sub.id))?.cancelAtPeriodEnd).toBe(
			true
		);
		expect((await stopOf(target.userId))?.status).toBe("done");
	});

	test("before the stop ran (Polar down): the unban does not cancel the stop", async () => {
		const target = await subscriber();
		const t0 = new Date();
		await banAt(target, t0);
		polar.down = new Error("Polar 503");
		await run(t0);
		await unbanFromWebsite(
			STAFF,
			{
				target: { id: target.userId, label: "player", steamId: target.steamId },
			},
			later(t0, 10_000)
		);
		expect((await stopOf(target.userId))?.status).toBe("pending");
		polar.down = null;
		await run(later(t0, MINUTE));
		expect(polar.get(target.sub.id)?.cancelAtPeriodEnd).toBe(true);
	});
});
