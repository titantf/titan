// "Event starting soon" (runEventReminders, push-event-reminders job): once
// per event start for Going/Maybe RSVPs, each occurrence of a series on its
// own, nothing for players who switched event reminders off. Who answers after
// the first run is told by the next one (#6443).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { failOnCall } from "../market/testing/failpoint";

const DB_URL = process.env.MOBILE_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	EventModel,
	EventRegistrationModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	PushOnceModel,
} = await import("@hype/db");
const { runEventReminders } = await import("./alerts");

let seq = 0;
/** A player profile; `eventReminders: false` = switched off in settings. */
async function makePlayer(eventReminders?: boolean): Promise<string> {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	await ProfileModel.create({
		name: `reminder-${seq}`,
		...(eventReminders === undefined
			? {}
			: { notificationPrefs: { eventReminders } }),
		steamId: String(76_561_198_400_000_000n + BigInt(seq)),
		userId,
	});
	return String(userId);
}

/** Who has a reminder of this event, one entry per notification. */
async function remindedOf(eventId: unknown): Promise<string[]> {
	const notes = await NotificationModel.find({
		"payload.eventId": String(eventId),
	}).lean();
	return notes.map((n) => String(n.recipientId)).sort();
}

const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000);

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await Promise.all([
		ProfileModel.init(),
		NotificationModel.init(),
		PushOnceModel.init(),
		EventModel.init(),
		EventRegistrationModel.init(),
	]);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("event starting soon", () => {
	test("notifies yes/maybe RSVPs exactly once", async () => {
		const [yes, maybe, no] = [
			await makePlayer(),
			await makePlayer(),
			await makePlayer(),
		];
		const event = await EventModel.create({
			startAt: inMinutes(20),
			title: "Saxton Hale night",
		});
		await EventRegistrationModel.insertMany([
			{ eventId: event._id, response: "yes", userId: yes },
			{ eventId: event._id, response: "maybe", userId: maybe },
			{ eventId: event._id, response: "no", userId: no },
		]);
		const [a, b] = await Promise.all([
			runEventReminders(),
			runEventReminders(),
		]);
		expect(a.notified + b.notified).toBe(2);
		expect(await runEventReminders()).toEqual({ events: 0, notified: 0 });
		const notes = await NotificationModel.find({
			"payload.eventId": String(event._id),
		}).lean();
		expect(notes.map((n) => String(n.recipientId)).sort()).toEqual(
			[yes, maybe].sort()
		);
		expect(notes[0]?.type).toBe("event.starting_soon");
		expect((notes[0]?.payload as { href?: string } | undefined)?.href).toBe(
			`/events/${String(event._id)}`
		);
	});

	test("skips players who switched event reminders off", async () => {
		const [keen, quiet] = [await makePlayer(true), await makePlayer(false)];
		const event = await EventModel.create({
			startAt: inMinutes(10),
			title: "Opt-out night",
		});
		await EventRegistrationModel.insertMany([
			{ eventId: event._id, response: "yes", userId: keen },
			{ eventId: event._id, response: "yes", userId: quiet },
		]);
		expect(await runEventReminders()).toEqual({ events: 1, notified: 1 });
		const notes = await NotificationModel.find({
			"payload.eventId": String(event._id),
		}).lean();
		expect(notes.map((n) => String(n.recipientId))).toEqual([keen]);
	});

	test("who answers after the first run is told once by the next (#6443)", async () => {
		const [early, late, quiet, gone] = [
			await makePlayer(),
			await makePlayer(),
			await makePlayer(false),
			await makePlayer(),
		];
		const event = await EventModel.create({
			startAt: inMinutes(25),
			title: "Late crowd night",
		});
		const answer = (userId: string, response: "maybe" | "no" | "yes") =>
			EventRegistrationModel.updateOne(
				{ eventId: event._id, userId },
				{ $set: { respondedAt: new Date(), response } },
				{ upsert: true }
			);
		await answer(early, "yes");
		await answer(gone, "no");
		expect(await runEventReminders()).toEqual({ events: 1, notified: 1 });

		await answer(late, "maybe");
		await answer(quiet, "yes");
		const [a, b] = await Promise.all([
			runEventReminders(),
			runEventReminders(),
		]);
		expect(a.notified + b.notified).toBe(1);
		expect(await remindedOf(event._id)).toEqual([early, late].sort());

		// Another answer of a player who was told does not tell them again.
		await answer(early, "maybe");
		await answer(late, "yes");
		expect(await runEventReminders()).toEqual({ events: 0, notified: 0 });
		// Nor when they cleared the notification in between.
		await NotificationModel.deleteMany({ recipientId: late });
		await answer(late, "maybe");
		expect(await runEventReminders()).toEqual({ events: 0, notified: 0 });
	});

	test("an event nobody had answered yet still reminds (#6443)", async () => {
		const event = await EventModel.create({
			startAt: inMinutes(20),
			title: "Spontaneous night",
		});
		expect(await runEventReminders()).toEqual({ events: 1, notified: 0 });
		const fan = await makePlayer();
		await EventRegistrationModel.create({
			eventId: event._id,
			response: "yes",
			userId: fan,
		});
		expect(await runEventReminders()).toEqual({ events: 0, notified: 1 });
		expect(await remindedOf(event._id)).toEqual([fan]);
	});

	test("an answer from before the first run is not told later", async () => {
		const fan = await makePlayer();
		const event = await EventModel.create({
			startAt: inMinutes(20),
			title: "Told by the last release",
		});
		await EventRegistrationModel.create({
			eventId: event._id,
			respondedAt: inMinutes(-60),
			response: "yes",
			userId: fan,
		});
		await PushOnceModel.create({
			expiresAt: inMinutes(60),
			key: `event-starting:${String(event._id)}:${event.startAt.getTime()}`,
		});
		expect(await runEventReminders()).toEqual({ events: 0, notified: 0 });
		expect(await remindedOf(event._id)).toEqual([]);
	});

	test("an event that fails does not hold up the others (#6443)", async () => {
		const fan = await makePlayer();
		const events = await EventModel.create([
			{ startAt: inMinutes(15), title: "First night" },
			{ startAt: inMinutes(16), title: "Second night" },
		]);
		await EventRegistrationModel.insertMany(
			events.map((e) => ({ eventId: e._id, response: "yes", userId: fan }))
		);
		const armed = failOnCall(NotificationModel, "insertMany");
		try {
			await expect(runEventReminders()).rejects.toThrow(
				"1 event reminders could not be sent"
			);
		} finally {
			armed.restore();
		}
		const told = () =>
			NotificationModel.countDocuments({
				recipientId: fan,
				type: "event.starting_soon",
			});
		expect(await told()).toBe(1);
		expect(await runEventReminders()).toEqual({ events: 1, notified: 1 });
		expect(await told()).toBe(2);
	});

	test("each occurrence of a series reminds once", async () => {
		const fan = await makePlayer();
		const root = await EventModel.create({
			startAt: inMinutes(5),
			title: "Weekly MvM",
		});
		const next = await EventModel.create({
			parentId: root._id,
			startAt: inMinutes(25),
			title: "Weekly MvM",
		});
		const later = await EventModel.create({
			parentId: root._id,
			startAt: inMinutes(7 * 24 * 60),
			title: "Weekly MvM",
		});
		await EventRegistrationModel.insertMany(
			[root, next, later].map((e) => ({
				eventId: e._id,
				response: "yes",
				userId: fan,
			}))
		);
		expect(await runEventReminders()).toEqual({ events: 2, notified: 2 });
		expect(await runEventReminders()).toEqual({ events: 0, notified: 0 });
		const ids = await NotificationModel.distinct("payload.eventId", {
			recipientId: new mongoose.Types.ObjectId(fan),
		});
		expect(ids.sort()).toEqual([String(root._id), String(next._id)].sort());
		// A week later the next occurrence gets its own reminder.
		expect(
			await runEventReminders({
				now: new Date(later.startAt.getTime() - 60_000),
			})
		).toEqual({ events: 1, notified: 1 });
	});
});
