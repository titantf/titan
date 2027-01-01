// Staff decisions on a player's event (#4261): only an event that waits for
// review is approved or rejected, and a cancelled date stays cancelled.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	EventFeeSettingsModel,
	EventModel,
	mongoose,
	NotificationModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import type { Actor, EventError } from "./access";
import { recordEventView } from "./engagement";
import {
	approveEvent,
	createEvent,
	deleteEvent,
	restoreEvent,
	updateEvent,
} from "./events";
import { eventInputSchema } from "./validation";

setDefaultTimeout(60_000);

const user = (role = "user"): Actor => ({
	role,
	steamId: null,
	userId: new mongoose.Types.ObjectId().toHexString(),
});
const mod = user("mod");

const soon = (hours: number) =>
	new Date(Date.now() + hours * 3_600_000).toISOString();

/** A player's event that waits for review. */
async function waiting() {
	const host = user();
	const { event } = await createEvent(
		host,
		eventInputSchema.parse({
			endAt: soon(3),
			startAt: soon(2),
			title: "Quiz night",
		})
	);
	return { host, id: String(event._id) };
}

const stored = async (id: string) => await EventModel.findById(id).lean();

const notices = async (host: Actor) =>
	(
		await NotificationModel.find({ recipientId: host.userId })
			.sort({ _id: 1 })
			.lean()
	).map(({ title }) => title);

const reject = (id: string) =>
	deleteEvent(mod, id, { all: true, reason: "spam", waiting: true });
const remove = (id: string) =>
	deleteEvent(mod, id, { all: true, reason: "spam" });

/** The words of a refusal, which is always a conflict. */
async function refusal(decision: Promise<unknown>): Promise<string> {
	const error = await decision.then(
		() => null,
		(e: EventError) => e
	);
	expect(error).toMatchObject({ code: "INVALID_STATE", status: 409 });
	return error?.message ?? "";
}

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
});

beforeEach(async () => {
	await clearTestDatabase();
	// The event fee has its own tests (./fee.test.ts).
	await EventFeeSettingsModel.create({ gems: 0 });
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("an event that no longer waits", () => {
	test("approved: neither approved nor rejected again, one notice", async () => {
		const { host, id } = await waiting();
		await approveEvent(mod, id);
		expect(await refusal(approveEvent(mod, id))).toContain("already approved");
		expect(await refusal(reject(id))).toContain("already approved");
		expect(await stored(id)).toMatchObject({ deleted: false, pending: false });
		expect(await notices(host)).toEqual(["Event Approved"]);

		// Taking down a public event is a decision of its own, and counts once.
		await remove(id);
		expect(await refusal(remove(id))).toContain("already removed");
		expect(await notices(host)).toEqual(["Event Approved", "Event Rejected"]);
	});

	test("rejected: stays rejected until staff restore it", async () => {
		const { host, id } = await waiting();
		await reject(id);
		expect(await refusal(approveEvent(mod, id))).toContain("already rejected");
		expect(await refusal(reject(id))).toContain("already rejected");
		expect((await stored(id))?.deleted).toBe(true);
		expect(await notices(host)).toEqual(["Event Rejected"]);
		await restoreEvent(mod, id, { all: true });
		expect(await stored(id)).toMatchObject({ deleted: false, pending: false });
	});

	test("changed by the host after staff read it: read again first", async () => {
		const { host, id } = await waiting();
		const version = async () =>
			(await stored(id))?.updatedAt.toISOString() ?? "";
		const seen = await version();
		// A page view is no change.
		expect(await recordEventView(id, "user:1")).toBe(true);
		expect(await version()).toBe(seen);
		await new Promise((done) => setTimeout(done, 2));
		await updateEvent(
			host,
			id,
			eventInputSchema.parse({
				endAt: soon(3),
				startAt: soon(2),
				title: "Something else",
			})
		);
		expect(await refusal(approveEvent(mod, id, { version: seen }))).toContain(
			"changed this event"
		);
		expect((await stored(id))?.pending).toBe(true);
		expect(await notices(host)).toEqual([]);
		await approveEvent(mod, id, { version: await version() });
		expect((await stored(id))?.pending).toBe(false);
	});

	test("two staff members at once: one approval, one notice", async () => {
		const { host, id } = await waiting();
		const both = await Promise.allSettled([
			approveEvent(mod, id),
			approveEvent(user("admin"), id),
		]);
		expect(both.map(({ status }) => status).sort()).toEqual([
			"fulfilled",
			"rejected",
		]);
		expect(await notices(host)).toEqual(["Event Approved"]);
	});
});

test("approving a series leaves its cancelled dates cancelled", async () => {
	const { host, id } = await waiting();
	const [kept, cancelled] = await EventModel.create(
		[7, 14].map((days) => ({
			hostId: host.userId,
			parentId: id,
			pending: true,
			startAt: new Date(soon(days * 24)),
			title: "Quiz night",
		}))
	);
	const gone = String(cancelled?._id);
	await deleteEvent(host, gone, { all: false, reason: "" });
	expect(await approveEvent(mod, id)).toEqual({ updated: 2 });
	expect((await stored(String(kept?._id)))?.pending).toBe(false);
	expect((await stored(gone))?.deleted).toBe(true);
});
