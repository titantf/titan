// The first date of a repeating event moves to another day of the series
// (#5958): sign-ups stay with the day they are for, against a real database.
import {
	afterAll,
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { EventModel, EventRegistrationModel, mongoose } from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import type { Actor } from "./access";
import { createEvent, deleteEvent, updateEvent } from "./events";
import { setRsvp } from "./rsvp";
import { eventInputSchema } from "./validation";

setDefaultTimeout(60_000);

const DAY_MS = 86_400_000;
const from = Date.now() + 30 * DAY_MS;
const iso = (days: number) => new Date(from + days * DAY_MS).toISOString();

const actor = (role: string): Actor => ({
	role,
	steamId: null,
	userId: new mongoose.Types.ObjectId().toHexString(),
});
const admin = actor("admin");
/** Every week from day `first` up to day 21. */
const weekly = (first: number) =>
	eventInputSchema.parse({
		boosts: [],
		canRegister: true,
		endAt: iso(first + 0.1),
		repeatEnd: iso(21.5),
		repeatInterval: "week",
		startAt: iso(first),
		title: "Weekly quiz",
	});

let id = "";

/** Every date in order: its day, how many come, as counted and as stored. */
async function dates() {
	const rows = await EventModel.find().sort({ startAt: 1 }).lean();
	return await Promise.all(
		rows.map(async (row) => ({
			deleted: row.deleted,
			first: String(row._id) === id,
			signedUp: await EventRegistrationModel.countDocuments({
				eventId: row._id,
			}),
			start: row.startAt.toISOString(),
			yes: row.rsvpCounts?.yes,
		}))
	);
}
const date = (day: number, yes: number, first = false) => ({
	deleted: false,
	first,
	signedUp: yes,
	start: iso(day),
	yes,
});

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
});

/** Days 0, 7, 14 and 21; one player comes on day 0, two on day 7. */
beforeEach(async () => {
	await EventModel.deleteMany({});
	await EventRegistrationModel.deleteMany({});
	const { event } = await createEvent(admin, weekly(0));
	id = String(event._id);
	const second = await EventModel.findOne({ parentId: event._id })
		.sort({ startAt: 1 })
		.orFail();
	await setRsvp(actor("user"), id, "yes");
	await setRsvp(actor("user"), String(second._id), "yes");
	await setRsvp(actor("user"), String(second._id), "yes");
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("a week later: the second date is the first one now, with its sign-ups", async () => {
	const updated = await updateEvent(admin, id, weekly(7));
	expect(updated.rsvpCounts.yes).toBe(2);
	expect(await dates()).toEqual([date(7, 2, true), date(14, 0), date(21, 0)]);
	expect(await EventRegistrationModel.countDocuments()).toBe(2);
});

test("a week earlier: the old first date keeps its sign-ups", async () => {
	await updateEvent(admin, id, weekly(-7));
	expect(await dates()).toEqual([
		date(-7, 0, true),
		date(0, 1),
		date(7, 2),
		date(14, 0),
		date(21, 0),
	]);
});

test("some days later: every date moves with its sign-ups", async () => {
	await updateEvent(admin, id, weekly(1));
	expect(await dates()).toEqual([date(1, 1, true), date(8, 2), date(15, 0)]);
});

test("a cancelled first date does not cancel the one that takes its place", async () => {
	await deleteEvent(admin, id, { all: false, reason: "No host" });
	await updateEvent(admin, id, weekly(7));
	expect(await dates()).toEqual([date(7, 2, true), date(14, 0), date(21, 0)]);
});
