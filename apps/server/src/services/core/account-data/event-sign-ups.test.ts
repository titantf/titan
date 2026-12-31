// What account deletion does with a player's answers to events (#6099): they go,
// and the counts of those events go down with them, once.
//
// Run: bun test src/services/core/account-data/event-sign-ups.test.ts
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { EventModel, EventRegistrationModel, mongoose } = await import(
	"@hype/db"
);
await import("../../../services");
const { setRsvp } = await import("../../events/rsvp");
const { eraseAccount } = await import("./delete");

setDefaultTimeout(60_000);

let seq = 0;
function player() {
	seq += 1;
	const id = new mongoose.Types.ObjectId();
	const steamId = String(76_561_198_670_000_000n + BigInt(seq));
	return { actor: { role: "user", steamId, userId: String(id) }, id, steamId };
}

const event = async (title: string) => {
	const row = await EventModel.create({
		canRegister: true,
		startAt: new Date(Date.now() + 86_400_000),
		title,
	});
	return String(row._id);
};

const counts = async (id: string) => {
	const row = await EventModel.findById(id).lean();
	return row?.rsvpCounts;
};

beforeAll(async () => {
	await resetTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("the answers of a deleted account leave the counts of their events", async () => {
	const [gone, other] = [player(), player()];
	const [quiz, raid] = [await event("Quiz"), await event("Raid")];
	await setRsvp(gone.actor, quiz, "yes");
	await setRsvp(other.actor, quiz, "yes");
	await setRsvp(gone.actor, raid, "maybe");
	expect(await counts(quiz)).toEqual({ maybe: 0, no: 0, yes: 2 });

	const erase = () => eraseAccount({ steamId: gone.steamId, userId: gone.id });
	const tally = await erase();
	expect(tally.failed).toEqual([]);
	expect(tally.deleted.event_registrations).toBe(2);
	expect(await counts(quiz)).toEqual({ maybe: 0, no: 0, yes: 1 });
	expect(await counts(raid)).toEqual({ maybe: 0, no: 0, yes: 0 });
	const left = await EventRegistrationModel.find().lean();
	expect(left.map((row) => String(row.userId))).toEqual([other.actor.userId]);

	// A second run finds nothing more to take off.
	expect((await erase()).deleted.event_registrations).toBeUndefined();
	expect(await counts(quiz)).toEqual({ maybe: 0, no: 0, yes: 1 });
});
