// Secret Santa after the last match: opening (once), auto-delivery of
// unopened parcels, and cancelling (every wrapped parcel returns to its giver).
import { beforeEach, describe, expect, test } from "bun:test";

import {
	InventoryItemModel,
	ItemHistoryModel,
	NotificationModel,
	PostModel,
	SecretSantaParcelModel,
} from "@hype/db";

import { cancelEvent, returnWrappedParcels } from "./cancel";
import type { SantaActor } from "./common";
import { autoDeliver, openParcel } from "./delivery";
import { finalMatch } from "./matching";
import { wrapGift } from "./parcels";
import {
	census,
	codeOf,
	dec,
	give,
	holdUp,
	inCycleOrder,
	inOrder,
	inventoryOf,
	loadEvent,
	makeItem,
	matchedEvent,
	openEvent,
	setupSantaDb,
	wipe,
	wrapOne,
} from "./test-helpers";
import { buildState } from "./views";

setupSantaDb();
beforeEach(wipe);

describe("opening day", () => {
	test("opening: not before opening day, once, items land with the recipient", async () => {
		const { event, players } = await matchedEvent(3);
		const [a, b] = (await inCycleOrder(players)) as [SantaActor, SantaActor];
		const parcel = await SecretSantaParcelModel.findOne({
			santaId: a.userId,
		}).lean();
		const ids = parcel?.items.map((i) => String(i.inventoryItemId)).sort();
		// The last match has not run: nothing opens, even on opening day.
		expect(await codeOf(() => openParcel(b, dec(25)))).toBe("NOT_OPEN_YET");
		await finalMatch(event._id, dec(24, 23));
		expect(await codeOf(() => openParcel(b, dec(24, 23, 59)))).toBe(
			"NOT_OPEN_YET"
		);
		const results = await Promise.allSettled([
			openParcel(b, dec(25)),
			openParcel(b, dec(25)),
			openParcel(b, dec(25)),
		]);
		expect(results.some((r) => r.status === "fulfilled")).toBe(true);
		expect(await inventoryOf(b)).toEqual(ids as string[]);
		expect(await codeOf(() => openParcel(b, dec(26)))).toBe("OK");
		expect(await inventoryOf(b)).toEqual(ids as string[]);
		expect(
			await NotificationModel.countDocuments({ type: "santa.opened" })
		).toBe(1);
		expect(
			await NotificationModel.countDocuments({ type: "santa.gift_opened" })
		).toBe(1);
		expect((await census()).size).toBe(3);
	});

	test("a wrapped copy keeps its serial and level; its history shows the hold and the gift", async () => {
		const { event, players } = await matchedEvent(3);
		const [a, b] = (await inCycleOrder(players)) as [SantaActor, SantaActor];
		const [row] = await give(a, await makeItem(), 1, {
			level: 7,
			serial: 990_001,
		});
		// A swap before the close: the new copy goes to the same recipient.
		await wrapGift(
			a,
			{ card: "", items: [row as string], paper: "kraft" },
			dec(15)
		);
		await finalMatch(event._id, dec(24, 23));
		await openParcel(b, dec(25));
		const copy = await InventoryItemModel.findById(row).lean();
		expect(String(copy?.userId)).toBe(b.userId);
		expect([copy?.serial, copy?.level]).toEqual([990_001, 7]);
		const entries = await ItemHistoryModel.find({ serial: 990_001 })
			.sort({ seq: 1 })
			.lean();
		expect(entries.map((e) => [e.event, e.via, String(e.holderId)])).toEqual([
			["locked", "secretsanta", a.userId],
			["traded", "secretsanta", b.userId],
		]);
	});

	test("unopened parcels are delivered after the open window, once", async () => {
		const { event, players } = await matchedEvent(3);
		await finalMatch(event._id, dec(24, 23));
		const [first] = players as [SantaActor];
		await openParcel(first, dec(25));
		const before = new Date(Date.UTC(2027, 0, 23, 23, 59));
		expect(await autoDeliver(event._id, before)).toEqual({
			delivered: 0,
			failed: 0,
		});
		const after = new Date(Date.UTC(2027, 0, 24));
		expect(await autoDeliver(event._id, after)).toEqual({
			delivered: 2,
			failed: 0,
		});
		expect(await autoDeliver(event._id, after)).toEqual({
			delivered: 0,
			failed: 0,
		});
		expect(
			await SecretSantaParcelModel.countDocuments({
				autoDelivered: true,
				state: "opened",
			})
		).toBe(2);
		expect((await loadEvent()).deliveredAt).toEqual(after);
		await inOrder(players, async (p) => {
			expect(await inventoryOf(p)).toHaveLength(1);
		});
		expect((await census()).size).toBe(3);
	});

	test("a delivered gift is never called opened: notice, page and feed", async () => {
		const { event, players } = await matchedEvent(3);
		await finalMatch(event._id, dec(24, 23));
		const [a, b] = (await inCycleOrder(players)) as [SantaActor, SantaActor];
		await openParcel(b, dec(25));
		const after = new Date(Date.UTC(2027, 0, 24));
		await autoDeliver(event._id, after);
		const titleFor = async (who: SantaActor) =>
			(
				await NotificationModel.findOne({
					recipientId: who.userId,
					type: "santa.gift_opened",
				}).lean()
			)?.title;
		expect(await titleFor(a)).toBe("Secret Santa: your gift was opened");
		expect(await titleFor(b)).toBe("Secret Santa: your gift was delivered");
		expect((await buildState(a, after)).viewer?.outgoing).toMatchObject({
			autoDelivered: false,
			state: "opened",
		});
		expect((await buildState(b, after)).viewer?.outgoing).toMatchObject({
			autoDelivered: true,
			state: "opened",
		});
		const posts = await PostModel.find({ kind: "santa_opened" }).lean();
		expect(posts.map(({ authorId }) => String(authorId))).toEqual([b.userId]);
	});

	test("one gift that fails holds up no other and is tried again", async () => {
		const { event, players } = await matchedEvent(4);
		await finalMatch(event._id, dec(24, 23));
		const [a, b, c] = (await inCycleOrder(players)) as [
			SantaActor,
			SantaActor,
			SantaActor,
		];
		// `a`'s gift lost its recipient, and neither it nor `b`'s can move.
		await SecretSantaParcelModel.updateOne(
			{ santaId: a.userId },
			{ $unset: { recipientId: 1 } }
		);
		const release = [await holdUp(a), await holdUp(b)];
		const after = new Date(Date.UTC(2027, 0, 24));
		expect(await autoDeliver(event._id, after)).toEqual({
			delivered: 2,
			failed: 2,
		});
		expect((await loadEvent()).deliveredAt ?? null).toBeNull();
		expect(
			await SecretSantaParcelModel.countDocuments({ state: "wrapped" })
		).toBe(2);
		await inOrder(release, (free) => free());
		const later = new Date(Date.UTC(2027, 0, 24, 0, 1));
		expect(await autoDeliver(event._id, later)).toEqual({
			delivered: 1,
			failed: 0,
		});
		expect((await loadEvent()).deliveredAt).toEqual(later);
		// `a` has the gift from the last player and their own one back.
		expect(await inventoryOf(a)).toHaveLength(2);
		expect(await inventoryOf(b)).toHaveLength(0);
		expect(await inventoryOf(c)).toHaveLength(1);
		expect((await census()).size).toBe(4);
	});
});

describe("cancel", () => {
	test("every wrapped parcel returns to its giver; nothing can be wrapped afterwards", async () => {
		const { event, players } = await openEvent(3);
		const [a, b, c] = players as [SantaActor, SantaActor, SantaActor];
		const rowsA = await wrapOne(a, 3);
		const rowsB = await wrapOne(b, 1);
		const spare = await give(c, await makeItem());
		const total = (await census()).size;
		expect(await cancelEvent(event._id, "Test reason", dec(16))).toEqual({
			cancelled: true,
			returned: 2,
		});
		expect(await inventoryOf(a)).toEqual([...rowsA].sort());
		expect(await inventoryOf(b)).toEqual([...rowsB].sort());
		expect((await census()).size).toBe(total);
		expect(
			await SecretSantaParcelModel.countDocuments({ state: "wrapped" })
		).toBe(0);
		expect(
			await NotificationModel.countDocuments({ type: "santa.cancelled" })
		).toBe(2);
		expect(
			await codeOf(() =>
				wrapGift(c, { card: "", items: spare, paper: "kraft" }, dec(16, 1))
			)
		).toBe("EVENT_CANCELLED");
		expect(await cancelEvent(event._id, "Again", dec(17))).toEqual({
			cancelled: false,
			returned: 0,
		});
		expect(await finalMatch(event._id, dec(24, 23))).toBeNull();
	});

	test("one gift that cannot go back holds up no other", async () => {
		const { event, players } = await openEvent(2);
		const [a, b] = players as [SantaActor, SantaActor];
		const rowsA = await wrapOne(a);
		const rowsB = await wrapOne(b);
		const free = await holdUp(a);
		expect(await cancelEvent(event._id, "Test reason", dec(16))).toEqual({
			cancelled: true,
			returned: 1,
		});
		expect(await inventoryOf(b)).toEqual(rowsB);
		expect(await returnWrappedParcels(event._id, dec(16))).toEqual({
			failed: 1,
			returned: 0,
		});
		await free();
		expect(await returnWrappedParcels(event._id, dec(16))).toEqual({
			failed: 0,
			returned: 1,
		});
		expect(await inventoryOf(a)).toEqual(rowsA);
	});

	test("not once parcels can be opened", async () => {
		const { event } = await matchedEvent(3);
		await finalMatch(event._id, dec(24, 23));
		expect(await cancelEvent(event._id, "Too late", dec(25))).toEqual({
			cancelled: false,
			returned: 0,
		});
		expect(
			await SecretSantaParcelModel.countDocuments({ state: "wrapped" })
		).toBe(3);
	});
});
