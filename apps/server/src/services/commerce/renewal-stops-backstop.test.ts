// Renewal stops beyond the website ban: the backstop sweep for bans that
// wrote no stop row (Better Auth admin endpoint, imported legacy bans), a
// request that lands while a run is busy, and the job's alerts.
import { beforeEach, describe, expect, test } from "bun:test";

import { PlusSubscriptionModel, RenewalStopModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { runStopBannedRenewals } from "../../jobs/pkg-commerce";
import { runRenewalStops } from "./renewal-stop-run";
import {
	banAt,
	DAY,
	FakePolar,
	later,
	localSubscription,
	makeBanTarget,
	recordSubscription,
	resetRenewalFixtures,
	stopOf,
} from "./renewal-stop-testing";
import {
	claimRenewalStop,
	closeRenewalStop,
	requestMissingRenewalStops,
	requestRenewalStop,
} from "./renewal-stops";
import { setupTestDb } from "./test-helpers";

setupTestDb("renewal_stops_backstop");

let polar: FakePolar;
beforeEach(async () => {
	polar = new FakePolar();
	await resetRenewalFixtures();
});

/** A player banned on the user document only, with a renewing subscription. */
async function bannedSubscriber(fields: Record<string, unknown> = {}) {
	const target = await makeBanTarget({
		banned: true,
		banReason: "legacy",
		...fields,
	});
	const sub = polar.add(target.userId);
	await recordSubscription(target.userId, sub);
	return { ...target, sub };
}

describe("backstop sweep", () => {
	test("a ban with no stop row gets one, and the run ends the subscription", async () => {
		const target = await bannedSubscriber();
		const now = new Date();
		const summary = await runRenewalStops({ gateway: polar, now });
		expect(summary).toMatchObject({ backfilled: 1, done: 1, failed: 0 });
		const stop = await stopOf(target.userId);
		expect(stop?.status).toBe("done");
		expect(stop?.banId ?? null).toBeNull();
		expect(polar.get(target.sub.id)?.cancelAtPeriodEnd).toBe(true);
	});

	test("a temporary ban that is still running counts; an expired one does not", async () => {
		const now = new Date();
		const running = await bannedSubscriber({ banExpires: later(now, DAY) });
		const expired = await bannedSubscriber({ banExpires: later(now, -DAY) });
		expect(await requestMissingRenewalStops(now)).toBe(1);
		expect(await stopOf(running.userId)).not.toBeNull();
		expect(await stopOf(expired.userId)).toBeNull();
	});

	test("a subscription whose last payment was refused counts", async () => {
		const target = await bannedSubscriber();
		await PlusSubscriptionModel.updateOne(
			{ polarSubscriptionId: target.sub.id },
			{ $set: { status: "past_due" } }
		);
		expect(await requestMissingRenewalStops(new Date())).toBe(1);
		expect((await stopOf(target.userId))?.status).toBe("pending");
	});

	test("not banned, or nothing renewing on record: no row", async () => {
		const free = await makeBanTarget();
		await recordSubscription(free.userId, polar.add(free.userId));
		const banned = await makeBanTarget({ banned: true });
		const ending = polar.add(banned.userId, { cancelAtPeriodEnd: true });
		await recordSubscription(banned.userId, ending);
		expect(await requestMissingRenewalStops(new Date())).toBe(0);
		expect(await RenewalStopModel.countDocuments({})).toBe(0);
	});

	test("never re-opens a finished stop, and runs twice without a second cancel", async () => {
		const target = await bannedSubscriber();
		const now = new Date();
		await runRenewalStops({ gateway: polar, now });
		// The webhook row is set back to renewing (say a late redelivery).
		await recordSubscription(target.userId, polar.add(target.userId));
		const again = await runRenewalStops({
			gateway: polar,
			now: later(now, DAY),
		});
		expect(again).toMatchObject({ backfilled: 0, done: 0 });
		expect((await stopOf(target.userId))?.status).toBe("done");
		expect(polar.ends()).toHaveLength(1);
	});
});

describe("a request during a run", () => {
	test("is not lost: the run does not close it and the next run checks again", async () => {
		const target = await makeBanTarget();
		const t0 = new Date();
		const ask = (at: Date) =>
			withTransaction((session) =>
				requestRenewalStop({ userId: target.userId }, session, at)
			);
		await ask(t0);
		const id = (await stopOf(target.userId))?._id;
		if (!id) {
			throw new Error("no stop row");
		}
		const claim = await claimRenewalStop(id, t0);
		expect(claim?.attempts).toBe(1);
		// A second ban lands while the run talks to Polar.
		const t1 = later(t0, 1000);
		await ask(t1);
		if (!claim) {
			throw new Error("not claimed");
		}
		expect(await closeRenewalStop(claim, [], t1)).toBe(false);
		const stop = await stopOf(target.userId);
		expect(stop?.status).toBe("pending");
		expect(stop?.attempts).toBe(0);
		expect(await runRenewalStops({ gateway: polar, now: t1 })).toMatchObject({
			done: 1,
		});
	});

	test("a row is claimed by one run only, and never while not due or once done", async () => {
		const target = await makeBanTarget();
		const t0 = new Date();
		await withTransaction((session) =>
			requestRenewalStop({ userId: target.userId }, session, t0)
		);
		const id = (await stopOf(target.userId))?._id;
		if (!id) {
			throw new Error("no stop row");
		}
		expect(await claimRenewalStop(id, later(t0, -1000))).toBeNull();
		const claims = await Promise.all([
			claimRenewalStop(id, t0),
			claimRenewalStop(id, t0),
		]);
		expect(claims.filter(Boolean)).toHaveLength(1);
		const [claim] = claims.filter((c) => c !== null);
		if (!claim) {
			throw new Error("not claimed");
		}
		expect(await closeRenewalStop(claim, [], t0)).toBe(true);
		expect(await claimRenewalStop(id, later(t0, 3_600_000))).toBeNull();
	});
});

/** A job context that keeps the alerts it is given. */
function jobContext() {
	const alerts: { data?: Record<string, unknown>; kind: string }[] = [];
	const ctx = {
		alert: (kind: string, _message: string, data?: Record<string, unknown>) => {
			alerts.push({ data, kind });
			return Promise.resolve();
		},
		log: () => undefined,
		signal: new AbortController().signal,
	};
	return { alerts, ctx };
}

describe("the job", () => {
	test("alerts staff while a stop keeps failing, and reports its counts", async () => {
		await bannedSubscriber();
		polar.down = new Error("Polar 503");
		const { alerts, ctx } = jobContext();
		const first = await runStopBannedRenewals(ctx, polar);
		expect(first).toEqual({
			backfilled: 1,
			bannedCharges: 0,
			done: 0,
			failed: 1,
			notFound: 0,
		});
		expect(alerts).toEqual([]);
		// Make the row due with enough failed attempts behind it.
		await RenewalStopModel.updateMany(
			{},
			{ $set: { attempts: 4, nextAttemptAt: new Date(0) } }
		);
		await runStopBannedRenewals(ctx, polar);
		expect(alerts.map((a) => a.kind)).toEqual(["renewal-stop-failing"]);
	});

	test("renewing on record but unknown to Polar: the row closes and staff get their own alert", async () => {
		const target = await makeBanTarget();
		// On record only: the fake Polar answers "not found" for it.
		await recordSubscription(target.userId, {
			cancelAtPeriodEnd: false,
			currentPeriodEnd: later(new Date(), DAY),
			id: "sub_other_org",
		});
		const now = new Date();
		await banAt(target, now);
		const { alerts, ctx } = jobContext();
		expect(await runStopBannedRenewals(ctx, polar)).toMatchObject({
			done: 1,
			notFound: 1,
		});
		expect(polar.ends()).toEqual(["end:sub_other_org"]);
		const stop = await stopOf(target.userId);
		expect(stop?.status).toBe("done");
		expect(stop?.subscriptions.map((s) => s.outcome)).toEqual(["gone"]);
		expect((await localSubscription("sub_other_org"))?.cancelAtPeriodEnd).toBe(
			false
		);
		expect(alerts).toEqual([
			{
				data: {
					notFound: [
						{
							polarSubscriptionIds: ["sub_other_org"],
							userId: String(target.userId),
						},
					],
				},
				kind: "renewal-stop-subscription-not-found",
			},
		]);
	});

	test("no alert when Polar knows every subscription it is asked about", async () => {
		await bannedSubscriber();
		const { alerts, ctx } = jobContext();
		expect(await runStopBannedRenewals(ctx, polar)).toMatchObject({
			done: 1,
			notFound: 0,
		});
		expect(alerts).toEqual([]);
	});

	test("no alert for a subscription Polar listed and then lost, with no renewing row on record", async () => {
		const target = await makeBanTarget();
		const sub = polar.add(target.userId);
		polar.vanishOnEnd.add(sub.id);
		await banAt(target, new Date());
		const { alerts, ctx } = jobContext();
		expect(await runStopBannedRenewals(ctx, polar)).toMatchObject({
			done: 1,
			notFound: 0,
		});
		expect((await stopOf(target.userId))?.subscriptions[0]?.outcome).toBe(
			"gone"
		);
		expect(alerts).toEqual([]);
	});

	test("an aborted run stops claiming rows", async () => {
		await bannedSubscriber();
		const controller = new AbortController();
		controller.abort();
		const summary = await runRenewalStops({
			gateway: polar,
			signal: controller.signal,
		});
		expect(summary).toMatchObject({ backfilled: 1, done: 0, failed: 0 });
		expect(polar.calls).toEqual([]);
	});
});
