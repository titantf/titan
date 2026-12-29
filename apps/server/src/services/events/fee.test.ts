// The gem fee of a new event (#396) against a real database: a player pays
// once with the creation or gets no event, staff pay nothing, a price that
// changed is never charged, and a rejected event gives the gems back once.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { EVENT_FEE_DEFAULT } from "@hype/contracts/event-fee-limits";
import {
	EventFeeSettingsModel,
	EventModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	ServerLogModel,
} from "@hype/db";
import { InsufficientFunds } from "@hype/db/lib/wallet";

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
import { eventFeeFor, getEventFeeSettings, saveEventFeeSettings } from "./fee";
import { eventInputSchema } from "./validation";

setDefaultTimeout(60_000);

let seq = 0;
/** A user with a balance. */
async function person(gems = 0, role = "user"): Promise<Actor> {
	seq += 1;
	const actor = {
		name: `${role}-${seq}`,
		role,
		steamId: String(76_561_198_500_000_000n + BigInt(seq)),
		userId: new mongoose.Types.ObjectId().toHexString(),
	};
	await ProfileModel.create({
		gems,
		name: actor.name,
		steamId: actor.steamId,
		userId: actor.userId,
	});
	return actor;
}

const input = (gems?: number, title = "Boss Night") =>
	eventInputSchema.parse({
		endAt: new Date(Date.now() + 3 * 3_600_000).toISOString(),
		gems,
		startAt: new Date(Date.now() + 2 * 3_600_000).toISOString(),
		title,
	});

const gemsOf = async (actor: Actor) =>
	(await ProfileModel.findOne({ userId: actor.userId }).lean())?.gems;

const ledgerOf = async (actor: Actor) =>
	(
		await LedgerEntryModel.find({ userId: actor.userId })
			.sort({ _id: 1 })
			.lean()
	).map((row) => [row.reason, row.delta]);

const setFee = (gems: number) =>
	EventFeeSettingsModel.updateOne({}, { $set: { gems } }, { upsert: true });

const reject = (staff: Actor, id: unknown) =>
	deleteEvent(staff, String(id), { all: true, reason: "spam" });

let mod: Actor;

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
});

beforeEach(async () => {
	await clearTestDatabase();
	mod = await person(0, "mod");
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("creating an event", () => {
	test("costs a player the default fee and stores it on the event", async () => {
		const host = await person(150);
		expect(await eventFeeFor(host)).toBe(EVENT_FEE_DEFAULT);
		const { event } = await createEvent(host, input(EVENT_FEE_DEFAULT));
		expect(await gemsOf(host)).toBe(50);
		expect(await ledgerOf(host)).toEqual([["event.create", -100]]);
		const row = await LedgerEntryModel.findOne({
			userId: host.userId,
		}).lean();
		expect([row?.refType, row?.refId]).toEqual(["Event", String(event._id)]);
		expect(event.feeGems).toBe(100);
		expect(String(event.feePaidBy)).toBe(host.userId);
	});

	test("too few gems: no event, nothing taken", async () => {
		const host = await person(99);
		await expect(createEvent(host, input(100))).rejects.toBeInstanceOf(
			InsufficientFunds
		);
		expect(await EventModel.countDocuments({})).toBe(0);
		expect(await gemsOf(host)).toBe(99);
	});

	test("two at once cannot spend the same gems", async () => {
		const host = await person(100);
		const results = await Promise.allSettled([
			createEvent(host, input(100, "One")),
			createEvent(host, input(100, "Two")),
		]);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await EventModel.countDocuments({})).toBe(1);
		expect(await gemsOf(host)).toBe(0);
	});

	test("a price that changed, or was not shown, is refused", async () => {
		const host = await person(500);
		await setFee(200);
		for (const shown of [100, 0, undefined]) {
			// biome-ignore lint/performance/noAwaitInLoops: one case after another
			await expect(createEvent(host, input(shown))).rejects.toMatchObject({
				code: "PRICE_CHANGED",
			});
		}
		expect(await EventModel.countDocuments({})).toBe(0);
		expect(await gemsOf(host)).toBe(500);
	});

	test("staff pay nothing, and 0 switches it off for everyone", async () => {
		const { event } = await createEvent(mod, input());
		expect(event.feeGems).toBe(0);
		await setFee(0);
		const host = await person();
		expect(await eventFeeFor(host)).toBe(0);
		await createEvent(host, input(0));
		await createEvent(host, input());
		expect(await LedgerEntryModel.countDocuments({})).toBe(0);
	});

	test("editing it costs nothing", async () => {
		const host = await person(100);
		const { event } = await createEvent(host, input(100));
		await updateEvent(host, String(event._id), input(undefined, "Renamed"));
		expect(await ledgerOf(host)).toHaveLength(1);
	});
});

describe("a rejected event", () => {
	test("gives everything back, once, and says so", async () => {
		const host = await person(100);
		const { event } = await createEvent(host, input(100));
		await setFee(300);
		await reject(mod, event._id);
		expect(await gemsOf(host)).toBe(100);
		const note = await NotificationModel.findOne({
			recipientId: host.userId,
		}).lean();
		expect(note?.message).toContain("(Reason: spam)");
		expect(note?.message).toContain("You got your 100 gems back.");
		const log = await ServerLogModel.findOne({}).sort({ _id: -1 }).lean();
		expect(log?.message).toContain("100 gems refunded");

		// A page from before the refund can neither approve nor reject it (#4261).
		const gone = { code: "INVALID_STATE", status: 409 };
		await expect(approveEvent(mod, String(event._id))).rejects.toMatchObject(
			gone
		);
		await expect(reject(mod, event._id)).rejects.toMatchObject(gone);
		expect((await EventModel.findById(event._id).lean())?.deleted).toBe(true);
		expect(
			await NotificationModel.countDocuments({ recipientId: host.userId })
		).toBe(1);

		// Rejected again after it was restored, edited and reviewed anew.
		await restoreEvent(mod, String(event._id), { all: true });
		await updateEvent(host, String(event._id), input());
		await reject(mod, event._id);
		expect(await gemsOf(host)).toBe(100);
		expect(await ledgerOf(host)).toEqual([
			["event.create", -100],
			["event.refund", 100],
		]);
	});

	test("pays what the host still owes first, and says so", async () => {
		const host = await person(100);
		const { event } = await createEvent(host, input(100));
		await LedgerEntryModel.create({
			balanceAfter: 0,
			currency: "gems",
			delta: 0,
			meta: { owed: 60 },
			reason: "exchange.card-refunded-owed",
			userId: host.userId,
		});
		await reject(mod, event._id);
		expect(await gemsOf(host)).toBe(40);
		expect((await ledgerOf(host)).slice(2)).toEqual([
			["event.refund", 100],
			["exchange.owed-paid", -60],
		]);
		const note = await NotificationModel.findOne({
			recipientId: host.userId,
		}).lean();
		expect(note?.message).toEndWith(
			"You got your 100 gems back. 60 gems of that paid what you still owed for a payment that was taken back."
		);
	});

	test("two staff members at once refund it once", async () => {
		const host = await person(100);
		const { event } = await createEvent(host, input(100));
		await Promise.allSettled([
			reject(mod, event._id),
			reject(await person(0, "admin"), event._id),
		]);
		expect(await gemsOf(host)).toBe(100);
	});

	test("can be rejected when the account that paid is gone", async () => {
		const host = await person(100);
		const { event } = await createEvent(host, input(100));
		await ProfileModel.deleteOne({ userId: host.userId });
		await reject(mod, event._id);
		expect((await EventModel.findById(event._id).lean())?.deleted).toBe(true);
	});
});

describe("no refund", () => {
	test("when the host deletes it, waiting or approved", async () => {
		const host = await person(200);
		const waiting = await createEvent(host, input(100, "One"));
		const approved = await createEvent(host, input(100, "Two"));
		await approveEvent(mod, String(approved.event._id));
		for (const { event } of [waiting, approved]) {
			// biome-ignore lint/performance/noAwaitInLoops: one case after another
			await deleteEvent(host, String(event._id), { all: true, reason: "" });
			// Staff cannot undo that choice by rejecting it afterwards.
			await expect(reject(mod, event._id)).rejects.toMatchObject({
				code: "INVALID_STATE",
			});
		}
		expect(await gemsOf(host)).toBe(0);
	});

	test("when staff take down an approved event", async () => {
		const host = await person(100);
		const { event } = await createEvent(host, input(100));
		await approveEvent(mod, String(event._id));
		await reject(mod, event._id);
		expect(await gemsOf(host)).toBe(0);
	});

	test("when staff reject the edit of an event they had approved", async () => {
		const host = await person(100);
		const { event } = await createEvent(host, input(100));
		await approveEvent(mod, String(event._id));
		const edited = await updateEvent(
			host,
			String(event._id),
			input(undefined, "Renamed")
		);
		expect(edited.pending).toBe(true);
		await reject(mod, event._id);
		expect((await EventModel.findById(event._id).lean())?.deleted).toBe(true);
		expect(await gemsOf(host)).toBe(0);
		expect(await ledgerOf(host)).toEqual([["event.create", -100]]);
		const note = await NotificationModel.findOne({
			recipientId: host.userId,
			type: "event.rejected",
		}).lean();
		expect(note?.message).toEndWith("(Reason: spam)");
	});
});

describe("the setting", () => {
	test("starts at the default; a change is kept and logged with its reason", async () => {
		expect(await getEventFeeSettings()).toEqual({
			gems: EVENT_FEE_DEFAULT,
			updatedAt: null,
		});
		const saved = await saveEventFeeSettings(
			{ id: mod.userId, name: "Admin", steamId: null },
			{ gems: 25, reason: "holiday price" }
		);
		expect(saved.gems).toBe(25);
		expect(saved.updatedAt).not.toBeNull();
		expect(await eventFeeFor(await person())).toBe(25);
		const log = await ServerLogModel.findOne({}).sort({ _id: -1 }).lean();
		expect(log?.message).toContain("(100 -> 25 gems): holiday price");
	});
});
