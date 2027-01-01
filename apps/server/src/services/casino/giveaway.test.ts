// Giveaway economy tests (local replica set, this process's shared hype_test_server_p<pid> database).
import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import { PRESENT_NAME } from "@hype/contracts/gift-wrap";
import {
	BankItemModel,
	BanModel,
	FoundEntryModel,
	GIVEAWAY_RULES,
	GiveawayItemModel,
	GiveawayModel,
	InventoryItemModel,
	ItemHistoryModel,
	mongoose,
	NotificationModel,
	ProfileModel,
} from "@hype/db";

import { giveTestTradeBan } from "../commerce/testing/trade-standing";
import { createGiveaway, drawExpiredGiveaways } from "./giveaway";
import { joinGiveaway } from "./giveaway-join";
import { listActiveGiveaways, listEndedGiveaways } from "./giveaway-reads";
import { giveawaysFor } from "./giveaway-viewer";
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

	test("the winner's name has no chat colour code", async () => {
		const host = await makeUser();
		const g = await createGiveaway(
			host,
			input(await makeStakeItems(host, [100]), { maxEntries: 1 })
		);
		await joinGiveaway(await makeUser({}, "<#ef8141>Poot Man"), g.id);
		const [ended] = (await listEndedGiveaways({ limit: 1 })).items;
		expect(ended?.winner?.name).toBe("Poot Man");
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

	test("a trade ban after the entry takes it out of the draw", async () => {
		const host = await makeUser();
		const [banned, other] = await Promise.all([makeUser(), makeUser()]);
		const draw = async (entrants: (typeof host)[]) => {
			const itemIds = await makeStakeItems(host, [300]);
			const g = await createGiveaway(host, input(itemIds));
			for (const entrant of entrants) {
				// biome-ignore lint/performance/noAwaitInLoops: one entry after the other
				await joinGiveaway(entrant, g.id);
			}
			return g.id;
		};
		const both = await draw([banned, other]);
		const alone = await draw([banned]);
		await giveTestTradeBan(banned.userId, banned.steamId);
		await GiveawayModel.updateMany(
			{},
			{ $set: { endsAt: new Date(Date.now() - 1000) } }
		);
		await drawExpiredGiveaways();
		expect(await GiveawayModel.findById(both).lean()).toMatchObject({
			entryCount: 1,
			winnerId: other.userId,
		});
		expect(await GiveawayModel.findById(alone).lean()).toMatchObject({
			returnedToHost: true,
			winnerId: host.userId,
		});
		expect(await inventoryOf(banned.userId)).toHaveLength(0);
		expect(await inventoryOf(host.userId)).toHaveLength(1);
		// Somebody did enter, so the host is not told that nobody did (#5938).
		const note = await NotificationModel.findOne({
			recipientId: host.id,
			type: "casino.giveaway.returned",
		}).lean();
		expect(note?.message).toStartWith("Your giveaway had no winner, so we");
	});

	test("a ban or a deleted account after the entry takes it out of the draw", async () => {
		const host = await makeUser();
		const [banned, gone, other] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser(),
		]);
		const draw = async (entrants: (typeof host)[]) => {
			const itemIds = await makeStakeItems(host, [300]);
			const g = await createGiveaway(host, input(itemIds));
			for (const entrant of entrants) {
				// biome-ignore lint/performance/noAwaitInLoops: one entry after the other
				await joinGiveaway(entrant, g.id);
			}
			return g.id;
		};
		const all = await draw([banned, gone, other]);
		const nobodyLeft = await draw([banned, gone]);
		await BanModel.create({
			lengthSeconds: 0,
			permanent: true,
			reason: "Cheating",
			steamId: banned.steamId,
		});
		// What a deletion leaves: the entry, and no profile.
		await ProfileModel.deleteOne({ userId: gone.userId });
		await GiveawayModel.updateMany(
			{},
			{ $set: { endsAt: new Date(Date.now() - 1000) } }
		);
		await drawExpiredGiveaways();
		expect(await GiveawayModel.findById(all).lean()).toMatchObject({
			entryCount: 1,
			winnerId: other.userId,
		});
		expect(await GiveawayModel.findById(nobodyLeft).lean()).toMatchObject({
			returnedToHost: true,
			winnerId: host.userId,
		});
		expect(await inventoryOf(banned.userId)).toHaveLength(0);
		expect(await inventoryOf(gone.userId)).toHaveLength(0);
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

describe("large giveaways (#680)", () => {
	const prices = (n: number) => Array.from({ length: n }, (_, i) => 10 + i);
	const sum = (n: number) => prices(n).reduce((a, b) => a + b, 0);
	const timed = async <T>(label: string, run: () => Promise<T>) => {
		const start = performance.now();
		const out = await run();
		// The size proof in the test output (CI log) for #680.
		process.stdout.write(
			`#680 ${label}: ${Math.round(performance.now() - start)} ms\n`
		);
		return out;
	};
	const expire = (id: string) =>
		GiveawayModel.updateOne(
			{ _id: id },
			{ $set: { endsAt: new Date(Date.now() - 1000) } }
		);

	test("1,200 items: hosted in one transaction, drawn, and the winner gets every item once", async () => {
		const host = await makeUser();
		const items = await makeStakeItems(host, prices(1200));
		const g = await timed("create 1200", () =>
			createGiveaway(host, input(items))
		);
		expect(g.pot).toBe(sum(1200));
		expect(await inventoryOf(host.userId)).toHaveLength(0);
		expect(await heldRowsOf(g.id)).toHaveLength(1200);
		expect(await GiveawayItemModel.countDocuments({ giveawayId: g.id })).toBe(
			1200
		);
		expect((await GiveawayModel.findById(g.id).lean())?.itemCount).toBe(1200);
		expect(
			await ItemHistoryModel.countDocuments({
				event: "locked",
				via: "giveaway",
			})
		).toBe(1200);

		const player = await makeUser();
		await joinGiveaway(player, g.id);
		await expire(g.id);
		await timed("draw 1200", () => drawExpiredGiveaways());
		const won = await inventoryOf(player.userId);
		expect(won).toHaveLength(1200);
		expect(new Set(won.map((row) => String(row.itemId))).size).toBe(1200);
		expect(await heldRowsOf(g.id)).toHaveLength(0);
		expect(await FoundEntryModel.countDocuments({ userId: player.id })).toBe(
			1200
		);
	}, 120_000);

	test("5,000 items (the cap): hosted, and returned to the host when nobody enters", async () => {
		expect(GIVEAWAY_RULES.maxItems).toBe(5000);
		const host = await makeUser();
		const items = await makeStakeItems(host, prices(5000));
		const g = await timed("create 5000", () =>
			createGiveaway(host, input(items))
		);
		expect(g.pot).toBe(sum(5000));
		expect(await heldRowsOf(g.id)).toHaveLength(5000);
		await expire(g.id);
		await timed("return 5000", () => drawExpiredGiveaways());
		const back = await inventoryOf(host.userId);
		expect(back).toHaveLength(5000);
		// Each copy goes back under the inventory id it had: nothing lost or doubled.
		expect(back.map((row) => String(row._id)).sort()).toEqual(
			[...items].sort()
		);
		expect((await GiveawayModel.findById(g.id).lean())?.returnedToHost).toBe(
			true
		);
	}, 180_000);

	test("a failure halfway through 1,200 items leaves every item in the inventory", async () => {
		const host = await makeUser();
		const items = await makeStakeItems(host, prices(1200));
		const nothingMoved = async () => {
			const rows = await inventoryOf(host.userId);
			expect(rows.map((row) => String(row._id)).sort()).toEqual(
				[...items].sort()
			);
			expect(await BankItemModel.countDocuments({})).toBe(0);
			expect(await GiveawayModel.countDocuments({})).toBe(0);
			expect(await GiveawayItemModel.countDocuments({})).toBe(0);
			expect(await ItemHistoryModel.countDocuments({})).toBe(0);
		};
		// Every item already left the inventory and was held when this fails.
		const spy = spyOn(GiveawayItemModel, "insertMany").mockImplementationOnce(
			(() => Promise.reject(new Error("crash halfway"))) as never
		);
		await expect(createGiveaway(host, input(items))).rejects.toThrow(
			"crash halfway"
		);
		spy.mockRestore();
		await nothingMoved();
		// A favourite among them: refused, nothing held.
		await InventoryItemModel.updateOne(
			{ _id: items.at(-1) },
			{ $set: { favourite: true } }
		);
		expect(await codeOf(createGiveaway(host, input(items)))).toBe(
			"ITEM_UNAVAILABLE"
		);
		await InventoryItemModel.updateOne(
			{ _id: items.at(-1) },
			{ $set: { favourite: false } }
		);
		await nothingMoved();
		// The retry after the failure goes through with every item.
		const g = await createGiveaway(host, input(items));
		expect(await heldRowsOf(g.id)).toHaveLength(1200);
		expect(await inventoryOf(host.userId)).toHaveLength(0);
	}, 120_000);

	test("above the cap: refused before anything is held, with the cap in the message", async () => {
		const host = await makeUser();
		const ids = Array.from({ length: GIVEAWAY_RULES.maxItems + 25 }, () =>
			new mongoose.Types.ObjectId().toHexString()
		);
		// The cap is checked before any promise starts, so the call itself throws.
		const error = await Promise.resolve()
			.then(() => createGiveaway(host, input(ids)))
			.catch((e: { code: string; message: string }) => ({
				code: e.code,
				message: e.message,
			}));
		expect(error).toEqual({
			code: "TOO_MANY_ITEMS",
			message:
				"A giveaway can hold at most 5,000 items. You picked 5,025: remove 25 and try again.",
		});
		expect(await GiveawayModel.countDocuments({})).toBe(0);
	});
});

describe("active list micro-cache", () => {
	test("each item comes as its copy, before and after the draw; a present stays hidden", async () => {
		const host = await makeUser();
		const [special = "", gift = ""] = await makeStakeItems(host, [500, 100]);
		await InventoryItemModel.updateOne(
			{ _id: special },
			{ $set: { level: 42, unusual: 13 } }
		);
		await InventoryItemModel.updateOne(
			{ _id: gift },
			{ $set: { unusual: 13, wrap: { at: new Date(), by: host.userId } } }
		);
		const g = await createGiveaway(
			host,
			input([special, gift], { maxEntries: 1 })
		);
		const expectItems = (items: unknown) => {
			expect(items).toMatchObject([
				{ level: 42, name: "Item 0", price: 500, unusual: { id: 13 } },
				{ itemId: "", name: PRESENT_NAME, price: 100, wrap: { self: false } },
			]);
			expect(JSON.stringify(items)).not.toContain("Item 1");
		};
		expectItems((await listActiveGiveaways())[0]?.items);
		await joinGiveaway(await makeUser(), g.id);
		expectItems((await listEndedGiveaways({ limit: 5 })).items[0]?.items);
	});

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

	test("the active list says what a player is in and what they host", async () => {
		const [host, player] = await Promise.all([makeUser(), makeUser()]);
		const g = await createGiveaway(
			host,
			input(await makeStakeItems(host, [500]))
		);
		const seenBy = async (viewer: { id: string } | null) => {
			const [row] = await giveawaysFor(await listActiveGiveaways(), viewer);
			return [row?.entered, row?.isHost];
		};
		expect(await seenBy(null)).toEqual([undefined, undefined]);
		expect(await seenBy(player)).toEqual([false, false]);
		expect(await seenBy(host)).toEqual([false, true]);
		await joinGiveaway(player, g.id);
		expect(await seenBy(player)).toEqual([true, false]);
		// The shared list stays without anyone's own marks.
		expect(await seenBy(null)).toEqual([undefined, undefined]);
	});
});
