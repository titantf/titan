// DB-backed tests (local replica set, throwaway database).

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	CalendarPostModel,
	CalendarViewModel,
	DailyRaidModel,
	EventAnnouncementModel,
	EventBoostModel,
	EventModel,
	EventRegistrationModel,
	mongoose,
	NotificationModel,
	RateLimitModel,
} from "@hype/db";
import type { z } from "zod";
import { clearTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";
import type { Actor } from "./access";
import { EventError } from "./access";
import { recordCalendarView } from "./calendar";
import type { DiscordMessage } from "./discord";
import { recordEventView } from "./engagement";
import { approveEvent, createEvent, deleteEvent, updateEvent } from "./events";
import {
	pickRaidGamemode,
	reportLiveNow,
	reportToday,
	startDailyRaid,
} from "./reports";
import { setRsvp } from "./rsvp";
import type { EventInput } from "./validation";
import { eventInputSchema } from "./validation";

const DB_URL = process.env.EVENTS_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;

const newId = () => new mongoose.Types.ObjectId().toHexString();
const user = (role = "user"): Actor => ({
	role,
	steamId: null,
	userId: newId(),
});

const input = (
	over: Partial<z.input<typeof eventInputSchema>> = {}
): EventInput =>
	eventInputSchema.parse({
		boosts: [{ icon: "fas fa-star", iconBg: "bg-purple", text: "2X XP" }],
		canRegister: true,
		endAt: new Date(Date.now() + 3 * 3_600_000).toISOString(),
		startAt: new Date(Date.now() + 2 * 3_600_000).toISOString(),
		title: "Test event",
		...over,
	});

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	// Clear documents instead of dropping the database (a drop that is still in
	// progress makes the following createCollection fail).
	for (const m of [
		EventModel,
		EventRegistrationModel,
		EventBoostModel,
		EventAnnouncementModel,
		DailyRaidModel,
		CalendarPostModel,
		CalendarViewModel,
		NotificationModel,
		RateLimitModel,
	]) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential setup keeps DDL simple
		await m.createCollection().catch(() => undefined);
		await m.syncIndexes();
		await m.collection.deleteMany({});
	}
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("create / moderation", () => {
	test("player events start pending, cannot add bonuses or recurrence", async () => {
		const player = user();
		const { event, childCount } = await createEvent(
			player,
			input({
				repeatEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(),
				repeatInterval: "week",
			})
		);
		expect(event.pending).toBe(true);
		expect(childCount).toBe(0);
		expect(await EventBoostModel.countDocuments({ eventId: event._id })).toBe(
			0
		);
	});

	test("admin recurring series: children inherit pending=false and staff bonuses", async () => {
		const admin = user("admin");
		const { event, childCount } = await createEvent(
			admin,
			input({
				repeatEnd: new Date(Date.now() + 22 * 86_400_000).toISOString(),
				repeatInterval: "week",
			})
		);
		expect(event.pending).toBe(false);
		expect(childCount).toBe(3);
		const children = await EventModel.find({ parentId: event._id }).lean();
		expect(children.every((c) => c.pending === false)).toBe(true);
		expect(await EventBoostModel.countDocuments({ eventId: event._id })).toBe(
			1
		);
	});

	test("only the host or an admin can edit; edits by players go back to review", async () => {
		const host = user();
		const { event } = await createEvent(host, input());
		await approveEvent(user("mod"), String(event._id));
		await expect(
			updateEvent(user(), String(event._id), input({ title: "Hacked" }))
		).rejects.toBeInstanceOf(EventError);
		const updated = await updateEvent(
			host,
			String(event._id),
			input({ title: "Renamed" })
		);
		expect(updated.title).toBe("Renamed");
		expect(updated.pending).toBe(true);
		expect(String(updated.hostId)).toBe(host.userId);
	});

	test("approve and reject notify the host", async () => {
		const host = user();
		const { event } = await createEvent(host, input());
		await approveEvent(user("mod"), String(event._id));
		await deleteEvent(user("mod"), String(event._id), {
			all: true,
			reason: "spam",
		});
		const notes = await NotificationModel.find({ recipientId: host.userId })
			.sort({ _id: 1 })
			.lean();
		expect(notes.map((n) => n.title)).toEqual([
			"Event Approved",
			"Event Rejected",
		]);
		expect(notes[1]?.message).toContain("(Reason: spam)");
		await expect(
			deleteEvent(user(), String(event._id), { all: false, reason: "" })
		).rejects.toBeInstanceOf(EventError);
	});
});

describe("RSVP", () => {
	test("refused when registration is disabled or event pending", async () => {
		const { event } = await createEvent(
			user("admin"),
			input({ canRegister: false })
		);
		await expect(
			setRsvp(user(), String(event._id), "yes")
		).rejects.toBeInstanceOf(EventError);
		const pending = await createEvent(user(), input());
		await expect(
			setRsvp(user(), String(pending.event._id), "yes")
		).rejects.toBeInstanceOf(EventError);
	});

	test("concurrent RSVPs by one user → exactly one registration, consistent counters", async () => {
		const { event } = await createEvent(user("admin"), input());
		const me = user();
		const responses = ["yes", "maybe", "no"] as const;
		await Promise.all(
			Array.from({ length: 15 }, (_, i) =>
				setRsvp(me, String(event._id), responses[i % 3] ?? "yes")
			)
		);
		const regs = await EventRegistrationModel.find({
			eventId: event._id,
		}).lean();
		expect(regs.length).toBe(1);
		const fresh = await EventModel.findById(event._id).lean();
		const counts = fresh?.rsvpCounts;
		expect((counts?.yes ?? 0) + (counts?.maybe ?? 0) + (counts?.no ?? 0)).toBe(
			1
		);
		expect(counts?.[regs[0]?.response as "yes"]).toBe(1);
	});

	test("many users in parallel + clearing", async () => {
		const { event } = await createEvent(user("admin"), input());
		const users = Array.from({ length: 10 }, () => user());
		await Promise.all(users.map((u) => setRsvp(u, String(event._id), "yes")));
		await setRsvp(users[0] as Actor, String(event._id), null);
		await setRsvp(users[1] as Actor, String(event._id), "maybe");
		const fresh = await EventModel.findById(event._id).lean();
		expect(fresh?.rsvpCounts).toMatchObject({ maybe: 1, no: 0, yes: 8 });
	});
});

describe("views", () => {
	test("event views are deduped per viewer", async () => {
		const { event } = await createEvent(user("admin"), input());
		const results = await Promise.all(
			Array.from({ length: 10 }, () =>
				recordEventView(String(event._id), "ip:1.2.3.4")
			)
		);
		expect(results.filter(Boolean).length).toBe(1);
		await recordEventView(String(event._id), "ip:5.6.7.8");
		expect((await EventModel.findById(event._id).lean())?.views).toBe(2);
	});

	test("calendar views are unique per user", async () => {
		const post = await CalendarPostModel.create({
			content: "x",
			title: "Post",
		});
		const viewer = user();
		const results = await Promise.all(
			Array.from({ length: 8 }, () => recordCalendarView(post._id, viewer))
		);
		expect(results.filter(Boolean).length).toBe(1);
		expect((await CalendarPostModel.findById(post._id).lean())?.views).toBe(1);
	});
});

describe("jobs are idempotent", () => {
	test("LIVE NOW posts each event once even when run concurrently", async () => {
		await EventModel.create({
			endAt: new Date(Date.now() + 3_600_000),
			rsvpCounts: {},
			startAt: new Date(Date.now() - 30_000),
			title: "Starting now",
		});
		const sent: DiscordMessage[][] = [];
		const send = (_url: string | null, messages: DiscordMessage[]) => {
			sent.push(messages);
			return Promise.resolve(true);
		};
		const results = await Promise.all([
			reportLiveNow(new Date(), send),
			reportLiveNow(new Date(), send),
			reportLiveNow(new Date(), send),
		]);
		expect(sent.length).toBe(1);
		expect(results.flatMap((r) => r.events).length).toBe(1);
	});

	test("daily digest once per day", async () => {
		let calls = 0;
		const send = () => {
			calls += 1;
			return Promise.resolve(true);
		};
		const now = new Date();
		await reportToday(now, send);
		const again = await reportToday(now, send);
		expect(calls).toBe(1);
		expect(again.skipped).toBe("already-posted");
	});

	test("daily raid: one per day, never repeats the previous gamemode", async () => {
		const send = () => Promise.resolve(true);
		const day = new Date("2026-03-01T00:01:00Z");
		const [a, b] = await Promise.all([
			startDailyRaid(day, send),
			startDailyRaid(day, send),
		]);
		expect(await DailyRaidModel.countDocuments({ day: "2026-03-01" })).toBe(1);
		expect(a.raid?.gamemode).toBe(b.raid?.gamemode as string);
		const next = await startDailyRaid(new Date("2026-03-02T00:01:00Z"), send);
		expect(next.raid?.gamemode).not.toBe(a.raid?.gamemode as string);
		for (let i = 0; i < 200; i += 1) {
			expect(pickRaidGamemode("MvM")).not.toBe("MvM");
		}
	});
});
