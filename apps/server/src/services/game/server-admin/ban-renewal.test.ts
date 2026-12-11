// An in-game ban asks for the target's card subscriptions to end at the
// period end, in the event transaction (exactly once however often the event
// is delivered), without calling Polar; an in-game unban leaves the stop.
// In-game bans last at most 7 days, so the run only ends a subscription whose
// paid period ends while the ban is still in force.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { BanModel, PlusSubscriptionModel, RenewalStopModel } from "@hype/db";
import { ADMIN_INGAME_BAN_MAX_MINUTES } from "@hype/game-contract";

import type { App } from "../../../app";
import { runRenewalStops } from "../../commerce/renewal-stop-run";
import {
	DAY,
	FakePolar,
	localSubscription,
	recordSubscription,
} from "../../commerce/renewal-stop-testing";
import {
	allResultsOf,
	banPayload,
	MOD,
	PLAYER,
	resetServerAdmin,
	resultOf,
	setSiteRole,
	setupServerAdmin,
	staffed,
	userIdOf,
} from "./testing";

let app: App;

beforeAll(async () => {
	app = await setupServerAdmin();
}, 120_000);

beforeEach(async () => {
	await resetServerAdmin();
	await RenewalStopModel.deleteMany({});
	await PlusSubscriptionModel.deleteMany({});
});

describe("in-game ban and renewals", () => {
	test("a ban writes one pending stop for the target, also under duplicate delivery", async () => {
		const sim = await staffed(app);
		const row = sim.emit("admin.ban", MOD, banPayload());
		const flush = await sim.flush({ concurrent: 3 });
		const applied = allResultsOf(sim, flush, row).filter(
			(r) => r.status === "applied"
		);
		expect(applied).toHaveLength(1);
		const ban = await BanModel.findOne({ steamId: PLAYER }).lean();
		const stops = await RenewalStopModel.find({}).lean();
		expect(stops).toHaveLength(1);
		expect(stops[0]).toMatchObject({ reason: "ban", status: "pending" });
		expect(String(stops[0]?.userId)).toBe(String(await userIdOf(PLAYER)));
		expect(String(stops[0]?.banId)).toBe(String(ban?._id));
	});

	test("a rejected ban writes no stop", async () => {
		const sim = await staffed(app);
		const self = sim.emit("admin.ban", MOD, banPayload(MOD));
		const flush = await sim.flush();
		expect(resultOf(sim, flush, self).status).toBe("rejected");
		expect(await RenewalStopModel.countDocuments({})).toBe(0);
	});

	test("an in-game unban leaves the stop as it is", async () => {
		const sim = await staffed(app);
		sim.emit("admin.ban", MOD, banPayload());
		await sim.flush();
		const before = await RenewalStopModel.findOne({}).lean();
		await setSiteRole(MOD, "admin");
		const unban = sim.emit("admin.unban", MOD, { targetSteamId: PLAYER });
		const flush = await sim.flush();
		expect(resultOf(sim, flush, unban).status).toBe("applied");
		const after = await RenewalStopModel.findOne({}).lean();
		expect(after).toEqual(before);
	});
});

describe("in-game ban length against the paid period", () => {
	/** The player renews at `periodEndInDays`; a ban of `minutes`; one run. */
	async function banThenRun(minutes: number, periodEndInDays: number) {
		const sim = await staffed(app);
		const polar = new FakePolar();
		const userId = await userIdOf(PLAYER);
		const sub = polar.add(userId, {
			currentPeriodEnd: new Date(Date.now() + periodEndInDays * DAY),
		});
		await recordSubscription(userId, sub);
		const row = sim.emit("admin.ban", MOD, banPayload(PLAYER, minutes));
		const flush = await sim.flush();
		expect(resultOf(sim, flush, row).status).toBe("applied");
		await runRenewalStops({ gateway: polar });
		const stop = await RenewalStopModel.findOne({ userId }).lean();
		return { outcome: stop?.subscriptions[0]?.outcome, polar, sub };
	}

	test("a 30-minute ban with a period ending in 10 days: no Polar write", async () => {
		const { outcome, polar, sub } = await banThenRun(30, 10);
		expect(polar.ends()).toEqual([]);
		expect(outcome).toBe("not_needed");
		expect((await localSubscription(sub.id))?.cancelAtPeriodEnd).toBe(false);
	});

	test("a 7-day ban with a period ending in 3 days: set to end", async () => {
		const { outcome, polar, sub } = await banThenRun(
			ADMIN_INGAME_BAN_MAX_MINUTES,
			3
		);
		expect(polar.ends()).toEqual([`end:${sub.id}`]);
		expect(outcome).toBe("set_to_end");
	});
});
