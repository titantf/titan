// The network Overcharge Storms (#1973): the stored plan, what staff change,
// what the site and the servers read, and the notice 10 minutes before.
//
// Run: bun test src/services/storms/storms.test.ts
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	STORM_ID_RE,
	type StormSettings,
	staffStormsSchema,
	stormsAnswerSchema,
} from "@hype/contracts/overcharge-storm";
import {
	mongoose,
	NetworkStormDayModel,
	NetworkStormModel,
	NotificationModel,
	ProfileModel,
	ServerLogModel,
} from "@hype/db";
import { StormsGameResponseSchema } from "@hype/game-contract";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { runStormNotices, STORM_NOTICE_TYPE } from "./notices";
import { MINUTE_MS } from "./plan";
import {
	cancelStorm,
	ensureStormPlan,
	gameStorms,
	readStormSettings,
	setStormSettings,
	staffStorms,
	startStorm,
	stormsAnswer,
} from "./storms";

setDefaultTimeout(30_000);

const actor = { id: new mongoose.Types.ObjectId(), name: "Staff" };
const MIDNIGHT = new Date("2026-12-25T00:00:00Z");
const NOON = new Date("2026-12-25T12:00:00Z");
const ON: StormSettings = {
	enabled: true,
	gapMinutes: 30,
	minutes: 15,
	perDay: 4,
};
const after = (at: Date, minutes: number) =>
	new Date(at.getTime() + minutes * MINUTE_MS);

const addStorm = (stormId: string, startsAt: Date, more = {}) =>
	NetworkStormModel.create({
		day: startsAt.toISOString().slice(0, 10),
		endsAt: after(startsAt, 15),
		startsAt,
		stormId,
		...more,
	});

beforeAll(async () => {
	await setupGameTests([
		"NetworkStorm",
		"NetworkStormDay",
		"NetworkStormSettings",
		"Notification",
		"Profile",
		"ServerLog",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

describe("the plan", () => {
	test("two servers of the API at once plan each day once", async () => {
		await setStormSettings(actor, { ...ON, enabled: false }, MIDNIGHT);
		await setStormSettings(actor, ON, MIDNIGHT);
		expect(await NetworkStormModel.countDocuments()).toBe(8);
		await Promise.all([
			NetworkStormDayModel.deleteMany({}),
			NetworkStormModel.deleteMany({}),
		]);
		const added = await Promise.all([
			ensureStormPlan(MIDNIGHT),
			ensureStormPlan(MIDNIGHT),
		]);
		expect(added.sort()).toEqual([0, 8]);
		expect(await ensureStormPlan(after(MIDNIGHT, 5))).toBe(0);
		const docs = await NetworkStormModel.find().sort({ startsAt: 1 }).lean();
		expect(docs).toHaveLength(8);
		for (const [i, doc] of docs.entries()) {
			expect(doc.stormId).toMatch(STORM_ID_RE);
			const next = docs[i + 1];
			if (next) {
				expect(
					next.startsAt.getTime() - doc.endsAt.getTime()
				).toBeGreaterThanOrEqual(30 * MINUTE_MS);
			}
		}
	});

	test("a day that is half over gets half of its Storms", async () => {
		await setStormSettings(actor, ON, NOON);
		const today = await NetworkStormModel.find({ day: "2026-12-25" }).lean();
		expect(today).toHaveLength(2);
		for (const doc of today) {
			expect(doc.startsAt.getTime()).toBeGreaterThan(after(NOON, 10).getTime());
		}
	});

	test("switched off, nothing is planned", async () => {
		await setStormSettings(actor, { ...ON, enabled: false }, MIDNIGHT);
		expect(await ensureStormPlan(MIDNIGHT)).toBe(0);
		expect(await NetworkStormModel.countDocuments()).toBe(0);
	});
});

describe("staff changes", () => {
	test("new settings leave a Storm players know about where it is", async () => {
		await addStorm("ocs-20261225-1", after(NOON, 5), { noticedAt: NOON });
		await addStorm("ocs-20261225-2", after(NOON, 90));
		await setStormSettings(actor, { ...ON, minutes: 20, perDay: 6 }, NOON);
		const docs = await NetworkStormModel.find({ day: "2026-12-25" })
			.sort({ startsAt: 1 })
			.lean();
		expect(docs[0]).toMatchObject({
			cancelledAt: null,
			startsAt: after(NOON, 5),
			stormId: "ocs-20261225-1",
		});
		for (const doc of docs.slice(1)) {
			expect(doc.endsAt.getTime() - doc.startsAt.getTime()).toBe(
				20 * MINUTE_MS
			);
		}
		expect(await readStormSettings()).toEqual({
			...ON,
			minutes: 20,
			perDay: 6,
		});
		const [line] = await ServerLogModel.find().lean();
		expect(JSON.stringify(line)).toContain("6 a day, 20 min each");
	});

	test("an old form does not undo what somebody else saved", async () => {
		// Opened while the Storms were on; then somebody switched them off.
		await setStormSettings(actor, { ...ON, enabled: false }, NOON);
		await setStormSettings(actor, { ...ON, minutes: 20, seen: ON }, NOON);
		const stored = { ...ON, enabled: false, minutes: 20 };
		expect(await readStormSettings()).toEqual(stored);
		expect(await NetworkStormModel.countDocuments()).toBe(0);
		await expect(
			setStormSettings(actor, { ...ON, minutes: 25, seen: ON }, NOON)
		).rejects.toMatchObject({
			code: "CHANGED_MEANWHILE",
			details: { stored },
			message: expect.stringContaining("Length is now 20 minutes"),
		});
		expect(await readStormSettings()).toEqual(stored);
	});

	test("switching off calls off what comes and lets the running one end", async () => {
		await addStorm("ocs-20261225-1", after(NOON, -5));
		await addStorm("ocs-20261225-2", after(NOON, 45), { noticedAt: NOON });
		await setStormSettings(actor, { ...ON, enabled: false }, NOON);
		const answer = await stormsAnswer(NOON);
		expect(answer.active?.id).toBe("ocs-20261225-1");
		expect(answer.upcoming).toEqual([]);
	});

	test("a start comes after the notice, and keeps the gap", async () => {
		const at = new Date(NOON.getTime() + 20_000);
		const view = await startStorm(actor, at);
		expect(staffStormsSchema.parse(view).storms).toEqual([
			{
				byStaff: true,
				endsAt: after(NOON, 26).toISOString(),
				id: "staff-20261225-1",
				kind: "overcharge",
				startsAt: after(NOON, 11).toISOString(),
				state: "upcoming",
			},
		]);
		await expect(startStorm(actor, after(at, 1))).rejects.toMatchObject({
			status: 409,
		});
		await cancelStorm(actor, "staff-20261225-1", after(at, 2));
		const again = await startStorm(actor, after(at, 3));
		expect(again.storms.map((s) => [s.id, s.state])).toEqual([
			["staff-20261225-2", "upcoming"],
			["staff-20261225-1", "cancelled"],
		]);
	});

	test("of two starts at the same time one wins", async () => {
		const results = await Promise.allSettled([
			startStorm(actor, NOON),
			startStorm(actor, NOON),
		]);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await NetworkStormModel.countDocuments()).toBe(1);
	});

	test("cancel ends a running Storm, and only once", async () => {
		await addStorm("ocs-20261225-1", after(NOON, -5));
		await cancelStorm(actor, "ocs-20261225-1", NOON);
		expect((await stormsAnswer(NOON)).active).toBeNull();
		expect((await gameStorms(NOON)).storms).toEqual([]);
		await expect(
			cancelStorm(actor, "ocs-20261225-1", NOON)
		).rejects.toMatchObject({ status: 409 });
		await expect(
			cancelStorm(actor, "ocs-20261225-9", NOON)
		).rejects.toMatchObject({ status: 404 });
	});
});

describe("answers", () => {
	test("the site and the servers read the same Storms", async () => {
		await addStorm("ocs-20261225-1", after(NOON, -5));
		await addStorm("ocs-20261225-2", after(NOON, 60));
		await addStorm("ocs-20261224-1", after(NOON, -60));
		await addStorm("ocs-20261227-1", after(NOON, 48 * 60));
		const site = stormsAnswerSchema.parse(await stormsAnswer(NOON));
		expect(site.active?.id).toBe("ocs-20261225-1");
		expect(site.upcoming.map((s) => s.id)).toEqual(["ocs-20261225-2"]);
		const game = StormsGameResponseSchema.parse(await gameStorms(NOON));
		expect(game.now).toBe(NOON.getTime() / 1000);
		expect(game.storms).toEqual([
			{
				endsAt: after(NOON, 10).getTime() / 1000,
				id: "ocs-20261225-1",
				kind: "overcharge",
				startsAt: after(NOON, -5).getTime() / 1000,
			},
			{
				endsAt: after(NOON, 75).getTime() / 1000,
				id: "ocs-20261225-2",
				kind: "overcharge",
				startsAt: after(NOON, 60).getTime() / 1000,
			},
		]);
		const staff = await staffStorms(NOON);
		expect(staff.storms.map((s) => s.state)).toEqual([
			"upcoming",
			"upcoming",
			"running",
			"over",
		]);
		expect(staff.hours.weekday).toHaveLength(24);
	});
});

describe("the notice", () => {
	const player = (n: number, notificationPrefs?: object) =>
		ProfileModel.create({
			name: `storm-${n}`,
			steamId: String(76_561_198_500_000_000n + BigInt(n)),
			userId: new mongoose.Types.ObjectId(),
			...(notificationPrefs ? { notificationPrefs } : {}),
		});

	test("only players who asked, once, and one Discord message", async () => {
		const wants = await player(1, { stormReminders: true });
		await player(2);
		await player(3, { stormReminders: false });
		await addStorm("ocs-20261225-1", after(NOON, 9));
		await addStorm("ocs-20261225-2", after(NOON, 60));
		const posted: { body: string; feed: string; key: string }[] = [];
		const post = (feed: string, key: string, body: unknown) => {
			posted.push({ body: JSON.stringify(body), feed, key });
			return Promise.resolve("off" as const);
		};
		const [a, b] = await Promise.all([
			runStormNotices(NOON, post),
			runStormNotices(NOON, post),
		]);
		expect(a.notified + b.notified).toBe(1);
		const notes = await NotificationModel.find({
			type: STORM_NOTICE_TYPE,
		}).lean();
		expect(notes).toHaveLength(1);
		expect(String(notes[0]?.recipientId)).toBe(String(wants.userId));
		expect(notes[0]?.message).toContain("in 9 minutes");
		// One key per Storm: the feed stores and sends it once.
		expect(new Set(posted.map((p) => `${p.feed} ${p.key}`))).toEqual(
			new Set(["events storm:ocs-20261225-1"])
		);
		expect(posted[0]?.body).toContain(
			`<t:${after(NOON, 9).getTime() / 1000}:R>`
		);
		expect(posted[0]?.body).toContain('"allowed_mentions":{"parse":[]}');
	});

	test("nothing for a cancelled Storm", async () => {
		await addStorm("ocs-20261225-1", after(NOON, 9), { cancelledAt: NOON });
		expect(await runStormNotices(NOON, () => Promise.resolve("off"))).toEqual({
			notified: 0,
			storms: 0,
		});
	});
});
