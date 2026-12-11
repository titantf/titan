// The live job layer end to end (local replica set): the scheduler's job
// change stream arms records and triggers runs, the dispatcher runs them at
// the due time. No cron schedule runs here, so whatever happens comes from
// the queue.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	DelayedJobModel,
	EventModel,
	GameRevCursorModel,
	GiveawayModel,
	HeartbeatPingModel,
	JobRunModel,
	mongoose,
	NotificationModel,
} from "@hype/db";

import { createGiveaway } from "../services/casino/giveaway";
import {
	clearCollections,
	makeStakeItems,
	makeUser,
	setupTestDb,
} from "../services/casino/test-helpers";
import type { LiveJobs } from "./live";
import { startLiveJobs } from "./live";
import { QUEUE_SAFETY_WAKE_MS } from "./queue/dispatcher";
import { DUE_MARGIN_MS } from "./stream/arming";
import { seedingTransitions, TRIGGER_KEY } from "./stream/triggers";
import { queueRows, until } from "./test-helpers";

setupTestDb("jobs_live");

let live: LiveJobs;

beforeAll(async () => {
	await GameRevCursorModel.deleteMany({});
	live = await startLiveJobs();
	await until(() => live.streamState() === "running", 10_000, "the job stream");
	// The fresh start asks each trigger job for one catch-up run: let them pass.
	await until(
		async () => (await DelayedJobModel.countDocuments({})) === 0,
		15_000,
		"the catch-up runs"
	);
	await live.dispatcher.idle();
}, 60_000);

afterAll(async () => {
	await live.close();
}, 30_000);

beforeEach(async () => {
	await clearCollections();
	await EventModel.collection.deleteMany({});
});

describe("delayed jobs from the job stream", () => {
	test("a giveaway is drawn right after its end, woken by its own update", async () => {
		const host = await makeUser();
		const items = await makeStakeItems(host, [100]);
		const g = await createGiveaway(host, {
			itemIds: items,
			durationSec: 3600,
			maxEntries: 0,
			message: "",
			title: "Ends soon",
		});
		// The dispatcher sleeps for minutes; only the stream can wake it in time.
		expect(QUEUE_SAFETY_WAKE_MS).toBeGreaterThan(60_000);
		const endsAt = new Date(Date.now() + 1500);
		await GiveawayModel.updateOne({ _id: g.id }, { $set: { endsAt } });
		await until(
			async () =>
				(await GiveawayModel.findById(g.id).lean())?.status === "ended",
			10_000,
			"the draw"
		);
		const run = await JobRunModel.findOne({ name: "draw-giveaways" }).lean();
		expect(run?.lastRunAt?.getTime()).toBeGreaterThanOrEqual(
			endsAt.getTime() + DUE_MARGIN_MS - 50
		);
		expect((await GiveawayModel.findById(g.id).lean())?.returnedToHost).toBe(
			true
		);
		await until(async () => (await queueRows("draw-giveaways")).length === 0);
	}, 20_000);

	test("an event edit moves its report and reminder rows; deleting it cancels them", async () => {
		const startAt = new Date(Date.now() + 2 * 3_600_000);
		const { insertedId } = await EventModel.collection.insertOne({
			deleted: false,
			pending: false,
			startAt,
			title: "Raid",
		});
		const runAts = async () =>
			(
				await DelayedJobModel.find({ key: String(insertedId) })
					.sort({ name: 1 })
					.lean()
			).map((r) => [r.name, r.runAt.getTime()]);
		await until(async () => (await runAts()).length === 2);
		expect(await runAts()).toEqual([
			["event-report", startAt.getTime() + DUE_MARGIN_MS],
			["push-event-reminders", startAt.getTime() - 30 * 60_000 + DUE_MARGIN_MS],
		]);
		const moved = new Date(startAt.getTime() + 3_600_000);
		await EventModel.collection.updateOne(
			{ _id: insertedId },
			{ $set: { startAt: moved } }
		);
		await until(
			async () => (await runAts())[0]?.[1] === moved.getTime() + DUE_MARGIN_MS
		);
		await EventModel.collection.updateOne(
			{ _id: insertedId },
			{ $set: { deleted: true } }
		);
		await until(async () => (await runAts()).length === 0);
	});
});

describe("event triggers", () => {
	test("a notification insert runs push-dispatch at once (no cron)", async () => {
		const before =
			(await JobRunModel.findOne({ name: "push-dispatch" }).lean())?.runCount ??
			0;
		const n = await NotificationModel.create({
			message: "hello",
			recipientId: new mongoose.Types.ObjectId(),
			title: "Test",
			type: "test.live",
		});
		// The dispatch claims the row (clears `push`) within the trigger delay.
		await until(
			async () =>
				(await NotificationModel.findById(n._id).lean())?.push !== true,
			8000,
			"push-dispatch"
		);
		// The claim happens inside the run: wait for that run to write its end.
		const runRecord = () =>
			JobRunModel.findOne({ name: "push-dispatch" }).lean();
		await until(
			async () => (await runRecord())?.lastStatus !== "running",
			8000,
			"the push-dispatch run to finish"
		);
		const after = await runRecord();
		expect(after?.runCount ?? 0).toBeGreaterThan(before);
		expect(after?.lastStatus).toBe("ok");
		await until(
			async () =>
				(await DelayedJobModel.countDocuments({
					key: TRIGGER_KEY,
					name: "push-dispatch",
				})) === 0
		);
	});

	test("seeding alerts fire on the transition into the seeding state only", async () => {
		const fires = seedingTransitions();
		const serverId = new mongoose.Types.ObjectId();
		const ping = async (players: number) =>
			(
				await HeartbeatPingModel.create({
					bots: 0,
					locked: false,
					map: "pl_upward",
					players,
					serverId,
					time: new Date(),
				})
			)._id;
		const beat = async (players: number) =>
			fires([
				{
					_id: { t: players },
					documentKey: { _id: serverId },
					ns: { coll: "game_servers" },
					operationType: "update",
					updateDescription: {
						updatedFields: { lastPingId: await ping(players) },
					},
				},
			]);
		// Seeding = 2 to 4 humans on a non-MvM map (isSeedingAlertState).
		expect(await beat(0)).toBe(false);
		expect(await beat(2)).toBe(true);
		// Still seeding: no new run per heartbeat.
		expect(await beat(3)).toBe(false);
		// Filled up, then seeding again: fires again.
		expect(await beat(24)).toBe(false);
		expect(await beat(4)).toBe(true);
	});
});
