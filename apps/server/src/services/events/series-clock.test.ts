// A repeating event keeps the hour it was picked at when clocks change (#4508),
// against a real database.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { EventModel, mongoose } from "@hype/db";
import type { z } from "zod";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import type { Actor } from "./access";
import { createEvent, updateEvent } from "./events";
import { eventInputSchema } from "./validation";

setDefaultTimeout(60_000);

const admin: Actor = {
	role: "admin",
	steamId: null,
	userId: new mongoose.Types.ObjectId().toHexString(),
};

const input = (over: Partial<z.input<typeof eventInputSchema>>) =>
	eventInputSchema.parse({
		boosts: [],
		canRegister: true,
		title: "Weekly quiz",
		...over,
	});

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("a series repeats on the clock its start was picked on, whoever edits it (#4508)", async () => {
	// Mondays at 20:00 in New York; its clocks go forward on 14 March 2027.
	const weekly = (over: Parameters<typeof input>[0] = {}) =>
		input({
			endAt: "2027-03-09T03:00:00Z",
			repeatEnd: "2027-03-23T03:59:59Z",
			repeatInterval: "week",
			startAt: "2027-03-09T01:00:00Z",
			timeZone: "America/New_York",
			...over,
		});
	const { event } = await createEvent(admin, weekly());
	const id = String(event._id);
	const dates = async () =>
		(await EventModel.find({ parentId: event._id }).sort({ startAt: 1 })).map(
			(e) => e.startAt.toISOString()
		);
	expect(await dates()).toEqual([
		"2027-03-16T00:00:00.000Z",
		"2027-03-23T00:00:00.000Z",
	]);

	const elsewhere = { timeZone: "Asia/Singapore" };
	await updateEvent(
		admin,
		id,
		weekly({ ...elsewhere, repeatEnd: "2027-03-30T15:59:59Z" })
	);
	expect(await dates()).toEqual([
		"2027-03-16T00:00:00.000Z",
		"2027-03-23T00:00:00.000Z",
		"2027-03-30T00:00:00.000Z",
	]);

	const moved = { ...elsewhere, startAt: "2027-03-09T02:00:00Z" };
	const updated = await updateEvent(admin, id, weekly(moved));
	expect(updated.timeZone).toBe("Asia/Singapore");
	expect(await dates()).toEqual([
		"2027-03-16T02:00:00.000Z",
		"2027-03-23T02:00:00.000Z",
	]);
});
