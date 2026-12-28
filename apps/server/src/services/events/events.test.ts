// DB-backed tests (local replica set, throwaway database).

import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	CalendarPostModel,
	CalendarViewModel,
	DailyRaidModel,
	EventAnnouncementModel,
	EventBoostModel,
	EventFeeSettingsModel,
	EventModel,
	EventRegistrationModel,
	mongoose,
	NotificationModel,
	RateLimitModel,
} from "@hype/db";
import type { z } from "zod";
import { clearTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";
import { postToFeed } from "../discord-feeds/post";
import { type Actor, EventError } from "./access";
import { recordCalendarView } from "./calendar";
import { recordEventView } from "./engagement";
import { approveEvent, createEvent, deleteEvent, updateEvent } from "./events";
import {
	announceNewEvent,
	currentRaid,
	pickRaidGamemode,
	reportLiveNow,
	reportStartingSoon,
	reportToday,
	startDailyRaid,
} from "./reports";
import { setRsvp } from "./rsvp";
import { type EventInput, eventInputSchema } from "./validation";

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
		EventFeeSettingsModel,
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
	// The event fee has its own tests (./fee.test.ts).
	await EventFeeSettingsModel.create({ gems: 0 });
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

test("a series that moves keeps its sign-ups and its cancelled dates (#4045)", async () => {
	const admin = user("admin");
	const from = Date.now() + 2 * 3_600_000;
	const iso = (days: number, minutes = 0) =>
		new Date(from + days * 86_400_000 + minutes * 60_000).toISOString();
	const weekly = (minutes: number, days: number) =>
		input({
			endAt: iso(0, minutes + 60),
			repeatEnd: iso(days),
			repeatInterval: "week",
			startAt: iso(0, minutes),
		});
	const { event } = await createEvent(admin, weekly(0, 22));
	const dates = () =>
		EventModel.find({ parentId: event._id }).sort({ startAt: 1 }).lean();
	const before = await dates();
	expect(before).toHaveLength(3);
	await setRsvp(user(), String(before[0]?._id), "yes");
	const cancel = { all: false, reason: "No host" };
	await deleteEvent(admin, String(before[1]?._id), cancel);
	await deleteEvent(admin, String(event._id), cancel);

	await updateEvent(admin, String(event._id), weekly(30, 29));
	const after = await dates();
	expect(after.slice(0, 3).map((d) => String(d._id))).toEqual(
		before.map((d) => String(d._id))
	);
	expect(after.map((d) => d.deleted)).toEqual([false, true, false, false]);
	expect(after.map((d) => d.startAt.toISOString())).toEqual(
		[7, 14, 21, 28].map((days) => iso(days, 30))
	);
	expect(after[0]?.rsvpCounts).toMatchObject({ yes: 1 });
	expect(
		await EventRegistrationModel.countDocuments({ eventId: after[0]?._id })
	).toBe(1);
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
	interface Posted {
		card: {
			author?: { name: string };
			description?: string;
			title: string;
			url: string;
		};
		feed: string;
		key: string;
		staleAt?: Date;
	}
	const recorder = () => {
		const posted: Posted[] = [];
		const post: typeof postToFeed = async (feed, key, body, options) => {
			// A feed that is off only claims.
			const off = { webhook: null };
			const claimed = await postToFeed(feed, key, body, options, off);
			if (claimed === "duplicate") {
				return claimed;
			}
			const [card] = body.embeds as Posted["card"][];
			posted.push({
				card: card as Posted["card"],
				feed,
				key,
				staleAt: options?.staleAt,
			});
			return "sent";
		};
		return { post, posted };
	};
	const MINUTE = 60_000;
	const eventAt = (
		startAt: Date,
		over: Partial<Record<string, unknown>> = {}
	) =>
		EventModel.create({
			endAt: new Date(startAt.getTime() + 3_600_000),
			rsvpCounts: {},
			startAt,
			title: "Raid night",
			...over,
		});

	beforeEach(async () => {
		await Promise.all([
			EventModel.deleteMany({}),
			EventAnnouncementModel.deleteMany({}),
		]);
	});

	test("an event that starts is posted once even when run concurrently", async () => {
		const event = await eventAt(new Date(Date.now() - 30_000));
		const { post, posted } = recorder();
		const results = await Promise.all([
			reportLiveNow(new Date(), post),
			reportLiveNow(new Date(), post),
			reportLiveNow(new Date(), post),
		]);
		expect(posted).toHaveLength(1);
		expect(posted[0]?.card.author?.name).toBe("Starting now");
		expect(posted[0]?.card.url).toEndWith(`/events/${event._id}`);
		expect(results.flatMap((r) => r.events).length).toBe(1);
		const [claim] = await EventAnnouncementModel.find({ kind: "live" }).lean();
		expect(claim?.sent).toBe(true);
	});

	test("each lead posts the events inside its own window, and a moved event again", async () => {
		const now = new Date("2026-05-01T12:00:00Z");
		const event = await eventAt(new Date(now.getTime() + 60 * MINUTE));
		const { post, posted } = recorder();
		const at = (min: number) => new Date(now.getTime() + min * MINUTE);
		const run = async (min: number) => {
			const before = posted.length;
			for (const kind of ["hourly", "half-hour", "five-minutes"] as const) {
				// biome-ignore lint/performance/noAwaitInLoops: in the order of the jobs
				await reportStartingSoon(kind, at(min), post);
			}
			return posted.slice(before).map((p) => p.key.split(":")[0]);
		};
		expect(await run(-1)).toEqual([]);
		expect(await run(0)).toEqual(["hourly"]);
		expect(await run(20)).toEqual([]);
		expect(await run(30)).toEqual(["half-hour"]);
		expect(await run(55)).toEqual(["five-minutes"]);
		expect(await run(60)).toEqual([]);
		expect(posted.every((p) => p.staleAt?.getTime() === at(60).getTime())).toBe(
			true
		);
		await EventModel.updateOne(
			{ _id: event._id },
			{ $set: { startAt: at(100) } }
		);
		expect(await run(60)).toEqual(["hourly"]);
	});

	test("several events share one card, with titles that can not format it", async () => {
		const now = new Date("2026-05-01T12:00:00Z");
		const startAt = new Date(now.getTime() + 45 * MINUTE);
		await eventAt(startAt, { title: "[free](https://evil.example) **now**" });
		for (let i = 0; i < 11; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: their order is checked
			await eventAt(startAt, { title: `Event ${i}` });
		}
		await eventAt(startAt, { pending: true, title: "Hidden" });
		const { post, posted } = recorder();
		await reportStartingSoon("hourly", now, post);
		expect(posted).toHaveLength(1);
		const lines = posted[0]?.card.description?.split("\n") ?? [];
		expect(lines).toHaveLength(11);
		expect(lines[0]).toStartWith("[\\[free\\]\\(https:");
		expect(lines[0]).not.toContain("https://evil");
		expect(lines[0]).toContain(`<t:${startAt.getTime() / 1000}:R>`);
		expect(lines[10]).toBe("and 2 more");
	});

	test("the daily post covers the rest of the Singapore day, once", async () => {
		const seven = new Date("2026-05-01T23:00:00Z"); // 2 May, 07:00 in Singapore
		const day = (iso: string, over = {}) => eventAt(new Date(iso), over);
		await day("2026-05-02T15:00:00Z", { title: "Tonight" });
		await day("2026-05-02T16:30:00Z", { title: "Tomorrow" });
		await day("2026-05-01T18:00:00Z", { title: "Over" });
		const allDay = new Date("2026-05-01T16:00:00Z");
		await day("2026-05-01T16:00:00Z", { endAt: allDay, title: "All day" });
		const before = new Date("2026-05-01T00:00:00Z");
		await day("2026-05-01T00:00:00Z", { endAt: before, title: "Day before" });
		// The same date at midnight in Tokyo and in New York, and the next one in Tokyo.
		for (const [at, title] of [
			["2026-05-01T15:00:00Z", "Japan day"],
			["2026-05-02T04:00:00Z", "New York day"],
			["2026-05-02T15:00:00Z", "Japan tomorrow"],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: three events in a test
			await day(at, { endAt: new Date(at), title });
		}
		const { post, posted } = recorder();
		await reportToday(seven, post);
		const again = await reportToday(
			new Date(seven.getTime() + 3_600_000),
			post
		);
		expect(again.skipped).toBe("already-posted");
		expect(posted).toHaveLength(1);
		expect(posted[0]?.key).toBe("daily:2026-05-02");
		const text = posted[0]?.card.description ?? "";
		expect(text).toContain("Tonight");
		expect(text).toContain("All day");
		expect(text).not.toContain("Tomorrow");
		expect(text).not.toContain("Over");
		expect(text).not.toContain("Day before");
		expect(text).toContain("Japan day");
		expect(text).toContain("New York day");
		expect(text).not.toContain("Japan tomorrow");
	});

	test("a free day is said so", async () => {
		const { post, posted } = recorder();
		await reportToday(new Date("2026-05-03T23:00:00Z"), post);
		expect(posted[0]?.card.description).toContain("free day");
	});

	test("a new event is posted once everybody can see it, a series for its root", async () => {
		const { post, posted } = recorder();
		const now = new Date();
		const root = await eventAt(new Date(now.getTime() + 86_400_000), {
			pending: true,
		});
		const child = await eventAt(new Date(now.getTime() + 2 * 86_400_000), {
			parentId: root._id,
		});
		expect(await announceNewEvent(root._id, now, post)).toBe(false);
		expect(posted).toHaveLength(0);
		await EventModel.updateOne({ _id: root._id }, { $set: { pending: false } });
		expect(await announceNewEvent(String(child._id), now, post)).toBe(true);
		expect(await announceNewEvent(root._id, now, post)).toBe(false);
		expect(posted.map((p) => p.key)).toEqual([`created:${root._id}`]);
		const old = await eventAt(new Date(now.getTime() - 86_400_000));
		expect(await announceNewEvent(old._id, now, post)).toBe(false);

		// A post that has to wait is dropped after a day, or once it is over.
		const soon = await eventAt(new Date(now.getTime() + 10 * MINUTE));
		expect(await announceNewEvent(soon._id, now, post)).toBe(true);
		expect(posted.map((p) => p.staleAt?.getTime())).toEqual([
			now.getTime() + 86_400_000,
			now.getTime() + 70 * MINUTE,
		]);
	});

	test("daily raid: one per day, never repeats the previous gamemode", async () => {
		const { post, posted } = recorder();
		const day = new Date("2026-03-01T00:01:00Z");
		const [a, b] = await Promise.all([
			startDailyRaid(day, post),
			startDailyRaid(day, post),
		]);
		expect(await DailyRaidModel.countDocuments({ day: "2026-03-01" })).toBe(1);
		expect(a.raid?.gamemode).toBe(b.raid?.gamemode as string);
		expect(posted.map((p) => [p.feed, p.key])).toEqual([
			["raids", "raid:2026-03-01"],
		]);
		const next = await startDailyRaid(new Date("2026-03-02T00:01:00Z"), post);
		expect(next.raid?.gamemode).not.toBe(a.raid?.gamemode as string);
		// An event from before the change that arrives late keeps its raid (#3761).
		const raidAt = async (at?: string) =>
			(await currentRaid(at ? new Date(at) : undefined))?.day;
		expect(await raidAt("2026-03-01T23:55:00Z")).toBe("2026-03-01");
		expect(await raidAt("2026-03-02T00:00:30Z")).toBe("2026-03-01");
		expect(await raidAt("2026-03-02T00:01:00Z")).toBe("2026-03-02");
		expect(await raidAt()).toBe("2026-03-02");
		for (let i = 0; i < 200; i += 1) {
			expect(pickRaidGamemode("MvM")).not.toBe("MvM");
		}
	});
});
