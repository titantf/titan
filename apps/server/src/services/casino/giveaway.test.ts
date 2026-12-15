// Giveaway economy tests (local replica set, this process's shared hype_test_server_p<pid> database).
import { beforeEach, describe, expect, spyOn, test } from "bun:test";

import {
	BankItemModel,
	FoundEntryModel,
	GiveawayModel,
	NotificationModel,
} from "@hype/db";

import {
	createGiveaway,
	drawExpiredGiveaways,
	listActiveGiveaways,
	listEndedGiveaways,
} from "./giveaway";
import { joinGiveaway } from "./giveaway-join";
import {
	clearCollections,
	codeOf,
	heldRowsOf,
	inventoryOf,
	makeStakeItems,
	makeUser,
	setupTestDb,
} from "./test-helpers";

setupTestDb("giveaway");
beforeEach(clearCollections);

const input = (itemIds: string[], extra: { maxEntries?: number } = {}) => ({
	itemIds,
	durationSec: 3600,
	maxEntries: extra.maxEntries ?? 0,
	message: "hello",
	title: "Free stuff",
});

describe("giveaways", () => {
	test("create holds inventory items; cap reached draws instantly; no double or own entry", async () => {
		const host = await makeUser();
		const items = await makeStakeItems(host, [1000, 250]);
		const g = await createGiveaway(host, input(items, { maxEntries: 2 }));
		expect(g.pot).toBe(1250);
		expect(await inventoryOf(host.userId)).toHaveLength(0);
		expect(await heldRowsOf(g.id)).toHaveLength(2);
		expect(await codeOf(joinGiveaway(host, g.id))).toBe("OWN");
		const [a, b, c] = await Promise.all([makeUser(), makeUser(), makeUser()]);
		await joinGiveaway(a, g.id);
		expect(await codeOf(joinGiveaway(a, g.id))).toBe("ENTERED");
		const results = await Promise.all([
			codeOf(joinGiveaway(b, g.id)),
			codeOf(joinGiveaway(c, g.id)),
		]);
		expect(results.filter((r) => r === "OK")).toHaveLength(1);
		const ended = await GiveawayModel.findById(g.id).lean();
		expect(ended?.status).toBe("ended");
		expect(ended?.entryCount).toBe(2);
		// The pot is in the winner's inventory and found-items inbox.
		const winnerId = String(ended?.winnerId);
		expect(await inventoryOf(winnerId)).toHaveLength(2);
		expect(await FoundEntryModel.countDocuments({ userId: winnerId })).toBe(2);
		expect(await heldRowsOf(g.id)).toHaveLength(0);
		expect(await BankItemModel.countDocuments({ deleted: true })).toBe(2);
		expect(await codeOf(createGiveaway(host, input(items)))).toBe(
			"ITEM_UNAVAILABLE"
		);
	});

	test("concurrency: the same items cannot back two giveaways", async () => {
		const host = await makeUser();
		const items = await makeStakeItems(host, [500]);
		const results = await Promise.all(
			Array.from({ length: 5 }, () =>
				codeOf(createGiveaway(host, input(items)))
			)
		);
		expect(results.filter((r) => r === "OK")).toHaveLength(1);
		expect(await GiveawayModel.countDocuments({})).toBe(1);
	});

	test("concurrency: one user joining in parallel gets a single entry", async () => {
		const host = await makeUser();
		const g = await createGiveaway(
			host,
			input(await makeStakeItems(host, [100]))
		);
		const user = await makeUser();
		const results = await Promise.all(
			Array.from({ length: 5 }, () => codeOf(joinGiveaway(user, g.id)))
		);
		expect(results.filter((r) => r === "OK")).toHaveLength(1);
		expect((await GiveawayModel.findById(g.id).lean())?.entryCount).toBe(1);
	});

	test("expired giveaway without entrants returns items to the host's inventory (once)", async () => {
		const host = await makeUser();
		const items = await makeStakeItems(host, [300]);
		const g = await createGiveaway(host, { ...input(items), durationSec: 60 });
		await GiveawayModel.updateOne(
			{ _id: g.id },
			{ $set: { endsAt: new Date(Date.now() - 1000) } }
		);
		const [r1, r2] = await Promise.all([
			drawExpiredGiveaways(),
			drawExpiredGiveaways(),
		]);
		expect((r1?.length ?? 0) + (r2?.length ?? 0)).toBe(1);
		const doc = await GiveawayModel.findById(g.id).lean();
		expect(doc?.returnedToHost).toBe(true);
		expect(await inventoryOf(host.userId)).toHaveLength(1);
		expect(await heldRowsOf(g.id)).toHaveLength(0);
		// A return is no find: the host's own items reach no found-items inbox.
		expect(await FoundEntryModel.countDocuments({ userId: host.id })).toBe(0);
		const notes = await NotificationModel.find({ recipientId: host.id }).lean();
		expect(notes).toHaveLength(1);
		expect(notes[0]?.message).toContain("inventory");
		expect(notes[0]?.message).not.toContain("bank");
	});

	test("after a legacy import new giveaways number past the imported ones", async () => {
		const host = await makeUser();
		await GiveawayModel.create({
			clientSeed: "c",
			durationSec: 60,
			endsAt: new Date(),
			hostId: host.userId,
			legacyId: 500,
			number: 500,
			serverSeed: "s",
			serverSeedHash: "h".repeat(64),
			startedAt: new Date(),
			status: "ended",
			title: "Imported",
		});
		const g = await createGiveaway(
			host,
			input(await makeStakeItems(host, [10]))
		);
		expect(g.number).toBe(501);
	});

	test("ended list is cursor-paginated", async () => {
		const host = await makeUser();
		for (let i = 0; i < 3; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential numbering
			const g = await createGiveaway(
				host,
				input(await makeStakeItems(host, [10]))
			);
			await GiveawayModel.updateOne(
				{ _id: g.id },
				{ $set: { endsAt: new Date(Date.now() - 1000) } }
			);
		}
		await drawExpiredGiveaways();
		const first = await listEndedGiveaways({ limit: 2 });
		expect(first.items.map((g) => g.number)).toEqual([3, 2]);
		expect(first.nextCursor).not.toBeNull();
		const second = await listEndedGiveaways({
			cursor: first.nextCursor ?? undefined,
			limit: 2,
		});
		expect(second.items.map((g) => g.number)).toEqual([1]);
		expect(second.nextCursor).toBeNull();
	});
});

describe("active list micro-cache", () => {
	test("pollers share one read; create / join / draw invalidate it", async () => {
		const host = await makeUser();
		const g1 = await createGiveaway(
			host,
			input(await makeStakeItems(host, [500]))
		);
		const first = await listActiveGiveaways();
		expect(first.map((g) => g.id)).toEqual([g1.id]);

		const spy = spyOn(GiveawayModel, "find");
		expect(await listActiveGiveaways()).toBe(first);
		expect(spy).not.toHaveBeenCalled();
		spy.mockRestore();

		const g2 = await createGiveaway(
			host,
			input(await makeStakeItems(host, [700]))
		);
		expect((await listActiveGiveaways()).map((g) => g.id).sort()).toEqual(
			[g1.id, g2.id].sort()
		);

		const player = await makeUser();
		await joinGiveaway(player, g1.id);
		const row = (await listActiveGiveaways()).find((g) => g.id === g1.id);
		expect(row?.entryCount).toBe(1);

		await drawExpiredGiveaways(new Date(Date.now() + 2 * 3600 * 1000));
		expect(await listActiveGiveaways()).toEqual([]);
	});
});
