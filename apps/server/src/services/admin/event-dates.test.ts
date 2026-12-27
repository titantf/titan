// Event dates (#872): the admin list of everything running with an end, and
// moving one end (legends hunt, season, event occurrence, challenge pack,
// advent calendar) with a staff log line and the old end kept for the record.
//
// Run: bun test src/services/admin/event-dates.test.ts
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	AdventCalendarModel,
	ChallengeSetModel,
	EventModel,
	LegendBossModel,
	LegendHuntModel,
	mongoose,
	SeasonModel,
	ServerLogModel,
	UserChallengeModel,
} from "@hype/db";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { listEventDates, setEventDate } from "./event-dates";

setDefaultTimeout(30_000);

const actor = { id: new mongoose.Types.ObjectId(), name: "Staff" };
const NOW = new Date("2026-12-19T08:00:00Z");
const OLD_END = new Date("2027-01-01T00:00:00Z");
/** 28 Feb 2027 23:59 SGT. */
const FEB_28 = "2027-02-28T15:59:00.000Z";

beforeAll(async () => {
	await setupGameTests([
		"AdventCalendar",
		"ChallengeSet",
		"Event",
		"LegendBoss",
		"LegendHunt",
		"Season",
		"ServerLog",
		"UserChallenge",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

async function seed() {
	await SeasonModel.create({
		endsAt: OLD_END,
		name: "Season 1",
		number: 1,
		players: 0,
		startsAt: new Date("2026-12-01T00:00:00Z"),
		status: "active",
	});
	const hunt = await LegendHuntModel.create({
		endsAt: OLD_END,
		launchAt: new Date("2026-12-18T12:00:00Z"),
		season: 1,
	});
	await LegendBossModel.create({
		className: "medic",
		hunt: hunt._id,
		maxHealth: 1_000_000,
		name: "Legend 7",
		robotHealth: 20_000,
		season: 1,
		slot: 7,
		steamId: "76561198000000107",
		team: "blu",
		wakesAt: new Date("2026-12-27T00:00:00Z"),
	});
	const event = await EventModel.create({
		endAt: new Date("2027-01-04T16:00:00Z"),
		parentId: new mongoose.Types.ObjectId(),
		startAt: new Date("2026-11-24T16:00:00Z"),
		title: "Christmas",
	});
	// Over already: not listed.
	await EventModel.create({
		endAt: new Date("2026-12-10T00:00:00Z"),
		startAt: new Date("2026-12-01T00:00:00Z"),
		title: "Old event",
	});
	const set = await ChallengeSetModel.create({
		categoryId: new mongoose.Types.ObjectId(),
		enabled: true,
		expiresAt: new Date("2027-01-16T00:00:00Z"),
		name: "Smissmas 2026",
		unlockAt: new Date("2026-12-01T00:00:00Z"),
	});
	await AdventCalendarModel.create({
		closesAt: new Date("2027-01-16T00:00:00Z"),
		liveAt: new Date("2026-12-01T00:00:00Z"),
		year: 2026,
	});
	return { event, hunt, set };
}

describe("listEventDates", () => {
	test("lists everything running with an end, soonest first", async () => {
		const { event, set } = await seed();
		const items = await listEventDates(NOW);
		expect(items.map((i) => i.key)).toEqual([
			"legends-hunt",
			"season",
			`event:${event._id.toString()}`,
			`challenge-set:${set._id.toString()}`,
			"advent:2026",
		]);
		expect(items.every((i) => i.locked === null)).toBe(true);
	});
});

describe("setEventDate", () => {
	test("moves every kind to the new end and logs old and new", async () => {
		const { event, hunt, set } = await seed();
		const keys = (await listEventDates(NOW)).map((i) => i.key);
		for (const key of keys) {
			// biome-ignore lint/performance/noAwaitInLoops: one move at a time
			const change = await setEventDate(
				actor,
				key,
				{ endsAt: FEB_28, reason: "Extended to end of February" },
				NOW
			);
			expect(change.to).toBe(FEB_28);
			expect(change.from).not.toBe(FEB_28);
		}
		const after = await listEventDates(NOW);
		expect(after.every((i) => i.endsAt === FEB_28)).toBe(true);
		expect((await LegendHuntModel.findById(hunt._id).lean())?.endsAt).toEqual(
			new Date(FEB_28)
		);
		expect((await EventModel.findById(event._id).lean())?.endAt).toEqual(
			new Date(FEB_28)
		);
		expect(
			(await ChallengeSetModel.findById(set._id).lean())?.expiresAt
		).toEqual(new Date(FEB_28));
		expect(
			(await AdventCalendarModel.findOne({ year: 2026 }).lean())?.closesAt
		).toEqual(new Date(FEB_28));
		expect((await SeasonModel.findOne({ number: 1 }).lean())?.endsAt).toEqual(
			new Date(FEB_28)
		);
		expect(await ServerLogModel.countDocuments()).toBe(5);
	});

	test("the game reads the contracts of a moved pack again", async () => {
		const { set } = await seed();
		const sent = new Date("2026-12-10T00:00:00Z");
		const rowOf = (setId: mongoose.Types.ObjectId, n: number) => ({
			challengeId: new mongoose.Types.ObjectId(),
			setId,
			steamId: `7656119800000020${n}`,
			userId: new mongoose.Types.ObjectId(),
		});
		const [moved, other] = await UserChallengeModel.insertMany([
			rowOf(set._id, 1),
			rowOf(new mongoose.Types.ObjectId(), 2),
		]);
		await UserChallengeModel.collection.updateMany(
			{},
			{ $set: { updatedAt: sent } }
		);
		await setEventDate(
			actor,
			`challenge-set:${set._id.toString()}`,
			{ endsAt: FEB_28, reason: "longer" },
			NOW
		);
		const savedAt = async (id: unknown) =>
			(await UserChallengeModel.collection.findOne({ _id: id as never }))
				?.updatedAt;
		expect(await savedAt(moved?._id)).not.toEqual(sent);
		expect(await savedAt(other?._id)).toEqual(sent);
	});

	test("refuses a past end, an end before the start and unknown keys", async () => {
		const { set } = await seed();
		await expect(
			setEventDate(
				actor,
				"legends-hunt",
				{ endsAt: "2026-12-18T00:00:00Z", reason: "typo" },
				NOW
			)
		).rejects.toThrow("future");
		await expect(
			setEventDate(
				actor,
				"legends-hunt",
				{ endsAt: "2026-12-26T00:00:00Z", reason: "too soon" },
				NOW
			)
		).rejects.toThrow("last legend wakes");
		await expect(
			setEventDate(
				actor,
				`challenge-set:${set._id.toString()}`,
				{ endsAt: "2029-01-01T00:00:00Z", reason: "far" },
				NOW
			)
		).rejects.toThrow("within");
		await expect(
			setEventDate(
				actor,
				`event:${new mongoose.Types.ObjectId().toString()}`,
				{ endsAt: FEB_28, reason: "none" },
				NOW
			)
		).rejects.toThrow();
		expect(await ServerLogModel.countDocuments()).toBe(0);
	});

	test("the campaign of an event moves with its event only", async () => {
		const { event, set } = await seed();
		const rootId = event.parentId as mongoose.Types.ObjectId;
		await EventModel.create({
			_id: rootId,
			challengeSetId: set._id,
			endAt: new Date("2026-10-02T00:00:00Z"),
			startAt: new Date("2026-10-01T00:00:00Z"),
			title: "Christmas",
		});
		await ChallengeSetModel.updateOne(
			{ _id: set._id },
			{ $set: { eventId: rootId } }
		);
		const key = `challenge-set:${set._id.toString()}`;
		expect((await listEventDates(NOW)).map((i) => i.key)).not.toContain(key);
		await expect(
			setEventDate(actor, key, { endsAt: FEB_28, reason: "longer" }, NOW)
		).rejects.toThrow();
		await setEventDate(
			actor,
			`event:${event._id.toString()}`,
			{ endsAt: FEB_28, reason: "longer" },
			NOW
		);
		expect(await ChallengeSetModel.findById(set._id).lean()).toMatchObject({
			expiresAt: new Date(FEB_28),
			unlockAt: event.startAt,
		});
	});

	test("a settled hunt cannot move", async () => {
		const { hunt } = await seed();
		await LegendHuntModel.updateOne(
			{ _id: hunt._id },
			{ $set: { settledAt: NOW } }
		);
		const row = (await listEventDates(NOW)).find(
			(i) => i.key === "legends-hunt"
		);
		expect(row?.locked).toBe("Settled");
		await expect(
			setEventDate(
				actor,
				"legends-hunt",
				{ endsAt: FEB_28, reason: "late" },
				NOW
			)
		).rejects.toThrow("settled");
	});
});
