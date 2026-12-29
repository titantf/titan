// A series whose dates differ (#4319), against a real database: a restore
// undoes one removal, and a series with its first date cancelled still waits,
// is approved or rejected from the list, and gives its fee back.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import type { StaffEventStatus } from "@hype/contracts/staff-events-news";
import { EventModel, mongoose, ProfileModel, ServerLogModel } from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import type { Actor } from "./access";
import {
	approveEvent,
	createEvent,
	deleteEvent,
	restoreEvent,
	updateEvent,
} from "./events";
import { countWaitingEvents } from "./series-review";
import { staffEvents } from "./staff-list";
import { eventInputSchema } from "./validation";

setDefaultTimeout(60_000);

const DAY = 86_400_000;
const FEE = 100;

let seq = 0;
async function person(role = "user"): Promise<Actor> {
	seq += 1;
	const actor = {
		name: `${role}-${seq}`,
		role,
		steamId: String(76_561_198_600_000_000n + BigInt(seq)),
		userId: new mongoose.Types.ObjectId().toHexString(),
	};
	await ProfileModel.create({
		gems: FEE,
		name: actor.name,
		steamId: actor.steamId,
		userId: actor.userId,
	});
	return actor;
}

let mod: Actor;
let host: Actor;
/** The three dates of a weekly series that waits; its host paid the fee. */
let dates: string[];
let start: number;

const input = (title = "Quiz night") =>
	eventInputSchema.parse({
		endAt: new Date(start + 3_600_000).toISOString(),
		gems: FEE,
		startAt: new Date(start).toISOString(),
		title,
	});

async function weekly(): Promise<string[]> {
	const { event } = await createEvent(host, input());
	const repeat = {
		repeatEnd: new Date(start + 15 * DAY),
		repeatInterval: "week" as const,
	};
	await EventModel.updateOne({ _id: event._id }, { $set: repeat });
	const later = await EventModel.create(
		[7, 14].map((days) => ({
			...repeat,
			endAt: new Date(start + days * DAY + 3_600_000),
			hostId: host.userId,
			parentId: event._id,
			pending: true,
			startAt: new Date(start + days * DAY),
			title: "Quiz night",
		}))
	);
	return [event, ...later].map(({ _id }) => String(_id));
}

const first = () => dates[0] ?? "";
const second = () => dates[1] ?? "";

const cancel = (id: string) =>
	deleteEvent(host, id, { all: false, reason: "No quiz master" });
const reject = (id: string) =>
	deleteEvent(mod, id, { all: true, reason: "spam", waiting: true });

/** Which dates are removed, in order. */
const removed = async () =>
	(await EventModel.find({}).sort({ startAt: 1 }).lean()).map((e) => e.deleted);

const gemsOf = async (actor: Actor) =>
	(await ProfileModel.findOne({ userId: actor.userId }).lean())?.gems;

const list = (status: StaffEventStatus) =>
	staffEvents(mod, { status }, { limit: 20, page: 1, skip: 0 });

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
});

beforeEach(async () => {
	await clearTestDatabase();
	start = Date.now() + DAY;
	mod = await person("mod");
	host = await person();
	dates = await weekly();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("restoring a series", () => {
	test("undoes the last removal: a date cancelled before stays cancelled", async () => {
		await cancel(second());
		expect(await reject(first())).toEqual({ updated: 2 });
		expect(await removed()).toEqual([true, true, true]);

		expect(await restoreEvent(mod, first(), { all: true })).toEqual({
			updated: 2,
		});
		expect(await removed()).toEqual([false, true, false]);
		expect((await EventModel.findById(second()).lean())?.remarks).toBe(
			"No quiz master"
		);

		// Asked again, it undoes the removal before that one.
		await restoreEvent(mod, first(), { all: true });
		expect(await removed()).toEqual([false, false, false]);
		await expect(
			restoreEvent(mod, first(), { all: true })
		).rejects.toMatchObject({ code: "INVALID_STATE" });
	});

	test("removed before the time was kept: every date comes back", async () => {
		await reject(first());
		await EventModel.updateMany({}, { $unset: { removedAt: 1 } });
		expect(await restoreEvent(mod, first(), { all: true })).toEqual({
			updated: 3,
		});
		expect(await removed()).toEqual([false, false, false]);
	});
});

describe("a waiting series whose first date is cancelled", () => {
	beforeEach(async () => {
		await cancel(first());
	});

	test("is listed as waiting, with its next date", async () => {
		expect(await countWaitingEvents()).toBe(1);
		const { counts, items } = await list("pending");
		expect(counts).toEqual({
			all: 1,
			deleted: 0,
			past: 0,
			pending: 1,
			upcoming: 0,
		});
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({
			canRemove: true,
			deleted: false,
			id: first(),
			pending: true,
			series: {
				dates: 3,
				firstCancelled: true,
				next: { id: second() },
				upcoming: 2,
			},
			state: "pending",
		});
	});

	test("approved from the list: the other dates are public", async () => {
		expect(await approveEvent(mod, first())).toEqual({ updated: 2 });
		expect(await removed()).toEqual([true, false, false]);
		expect(await EventModel.countDocuments({ pending: true })).toBe(0);
		expect(await countWaitingEvents()).toBe(0);
		const { counts, items } = await list("upcoming");
		expect(counts).toMatchObject({ deleted: 0, pending: 0, upcoming: 1 });
		expect(items[0]).toMatchObject({ pending: false, state: "upcoming" });
		await expect(approveEvent(mod, first())).rejects.toMatchObject({
			code: "INVALID_STATE",
		});

		// An edit by its host goes back to review, as for any other event.
		await updateEvent(host, first(), input("Quiz evening"));
		expect(await countWaitingEvents()).toBe(1);
	});

	test("rejected from the list: the fee goes back, once", async () => {
		expect(await gemsOf(host)).toBe(0);
		expect(await reject(first())).toEqual({ updated: 2 });
		expect(await removed()).toEqual([true, true, true]);
		expect(await gemsOf(host)).toBe(FEE);
		const log = await ServerLogModel.findOne({}).sort({ _id: -1 }).lean();
		expect(log?.message).toContain("(pending -> removed; 2 dates");
		const { counts, items } = await list("deleted");
		expect(counts).toMatchObject({ deleted: 1, pending: 0, upcoming: 0 });
		expect(items[0]).toMatchObject({ canRemove: false, state: "removed" });
		await expect(reject(first())).rejects.toMatchObject({
			code: "INVALID_STATE",
		});
		expect(await gemsOf(host)).toBe(FEE);
	});

	test("the host takes the rest away: no fee back", async () => {
		await deleteEvent(host, first(), { all: true, reason: "" });
		expect(await removed()).toEqual([true, true, true]);
		expect(await gemsOf(host)).toBe(0);
	});
});

test("the fee waits until the last date is rejected", async () => {
	const one = (id: string) =>
		deleteEvent(mod, id, { all: false, reason: "spam", waiting: true });
	await one(first());
	await one(second());
	expect(await gemsOf(host)).toBe(0);
	await one(dates[2] ?? "");
	expect(await gemsOf(host)).toBe(FEE);
});

describe("the fee once staff approved a date", () => {
	const edit = () => updateEvent(host, second(), input("Quiz night two"));

	test("stays paid when the host cancels the first date and an edit is rejected", async () => {
		await approveEvent(mod, first());
		await cancel(first());
		await edit();
		await reject(first());
		expect(await removed()).toEqual([true, true, true]);
		expect(await gemsOf(host)).toBe(0);
	});

	test("stays paid when the first date was cancelled before the approval", async () => {
		await cancel(first());
		await approveEvent(mod, second());
		await edit();
		await reject(first());
		expect(await removed()).toEqual([true, true, true]);
		expect(await gemsOf(host)).toBe(0);
	});
});
