// How many entered a giveaway from the old site (#4521), on every page that
// shows it (local replica set, this process's shared test database).
import { beforeEach, describe, expect, test } from "bun:test";
import { GiveawayEntryModel, GiveawayModel } from "@hype/db";

import {
	giveawayDetail,
	giveawayEntries,
	giveawayStatuses,
	listEndedGiveaways,
} from "./giveaway-reads";
import { clearCollections, makeUser, setupTestDb } from "./test-helpers";

setupTestDb("giveaway-entry-counts");
beforeEach(clearCollections);

describe("entry counts (#4521)", () => {
	test("an imported giveaway shows how many entered, though it came without that count", async () => {
		const [host, a, b] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser(),
		]);
		const imported = await GiveawayModel.create({
			clientSeed: "c",
			durationSec: 60,
			endsAt: new Date(),
			hostId: host.userId,
			legacyId: 7,
			number: 7,
			serverSeed: "s",
			serverSeedHash: "h".repeat(64),
			startedAt: new Date(),
			status: "ended",
			title: "Imported",
			winnerId: a.userId,
		});
		await GiveawayEntryModel.create(
			[a, b].map(({ steamId, userId }) => ({
				giveawayId: imported._id,
				steamId,
				userId,
			}))
		);
		const id = String(imported._id);
		const { items } = await listEndedGiveaways({});
		expect(items.map((row) => row.entryCount)).toEqual([2]);
		expect((await giveawayDetail("7"))?.entryCount).toBe(2);
		expect((await giveawayStatuses([id]))[0]?.entryCount).toBe(2);
		expect(await giveawayEntries(id)).toHaveLength(2);
		// Only shown: what was imported stays as it is.
		expect((await GiveawayModel.findById(id).lean())?.entryCount).toBe(0);
	});
});
