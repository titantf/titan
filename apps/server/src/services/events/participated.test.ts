// GET /api/events/participated: removed and pending events are not in the
// list, in the total or in the pages (#3927, #4504).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { EventModel, EventRegistrationModel, mongoose } from "@hype/db";
import { parsePage } from "@hype/db/lib/pagination";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import type { Actor } from "./access";
import { participatedEvents } from "./queries";

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

const userId = new mongoose.Types.ObjectId();
const viewer: Actor = { role: "user", steamId: null, userId: String(userId) };
const START = Date.now() - 86_400_000;

/** An event the viewer answered `minute` minutes after the start. */
async function answered(
	title: string,
	minute: number,
	state: { deleted?: boolean; pending?: boolean } = {}
) {
	const event = await EventModel.create({
		...state,
		hostId: new mongoose.Types.ObjectId(),
		startAt: new Date(START),
		title,
	});
	await EventRegistrationModel.create({
		eventId: event._id,
		respondedAt: new Date(START + minute * 60_000),
		response: "yes",
		userId,
	});
}

const read = async (page: number) => {
	const result = await participatedEvents(
		viewer,
		parsePage({ limit: 2, page })
	);
	return {
		pages: result.pages,
		titles: result.items.map((e) => e.title),
		total: result.total,
	};
};

describe("participated events", () => {
	test("removed events are left out before the paging", async () => {
		await answered("Oldest", 1);
		await answered("Middle", 2);
		await answered("Newest", 3);
		await answered("Removed 1", 4, { deleted: true });
		await answered("Removed 2", 5, { deleted: true });
		expect(await read(1)).toEqual({
			pages: 2,
			titles: ["Newest", "Middle"],
			total: 3,
		});
		expect(await read(2)).toEqual({ pages: 2, titles: ["Oldest"], total: 3 });
	});

	test("an event waits for its approval outside the list and the total", async () => {
		await answered("Edited", 6, { pending: true });
		expect(await read(1)).toEqual({
			pages: 2,
			titles: ["Newest", "Middle"],
			total: 3,
		});
		await EventModel.updateOne({ title: "Edited" }, { pending: false });
		expect(await read(1)).toEqual({
			pages: 2,
			titles: ["Edited", "Newest"],
			total: 4,
		});
	});
});
