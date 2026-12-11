// Secret Santa after the re-link: the change window for re-matched givers,
// opening (once), auto-delivery of unopened parcels, and cancelling (every
// wrapped parcel returns to its giver).
import { beforeEach, describe, expect, test } from "bun:test";

import {
	InventoryItemModel,
	ItemHistoryModel,
	NotificationModel,
	SecretSantaBanModel,
	SecretSantaParcelModel,
	SecretSantaThreadModel,
} from "@hype/db";

import { cancelEvent } from "./cancel";
import type { SantaActor } from "./common";
import { runDeadline } from "./deadline";
import { autoDeliver, openParcel } from "./delivery";
import { unwrapGift, wrapGift } from "./parcels";
import {
	census,
	codeOf,
	dec,
	give,
	inCycleOrder,
	inOrder,
	inventoryOf,
	loadEvent,
	makeItem,
	matchedEvent,
	setupSantaDb,
	wipe,
	wrapOne,
} from "./test-helpers";

setupSantaDb();
beforeEach(wipe);

describe("after the re-link", () => {
	test("a re-matched giver may change the gift until the final time, nobody may take one back", async () => {
		const { event, players } = await matchedEvent(4);
		const [a, b, c, d] = (await inCycleOrder(players)) as [
			SantaActor,
			SantaActor,
			SantaActor,
			SantaActor,
		];
		await inOrder([a, c, d], (p) => wrapOne(p));
		const spare = await give(a, await makeItem(), 2);
		const spareC = await give(c, await makeItem());
		// Between the deadline and the job nobody can change anything.
		expect(
			await codeOf(() =>
				wrapGift(a, { card: "", items: spare, paper: "kraft" }, dec(21, 0, 1))
			)
		).toBe("GIFT_CLOSED");
		await runDeadline(event._id, dec(21, 0, 2));
		const total = (await census()).size;
		// a now gives to c (b gave nothing): a may change, not unwrap.
		expect(await codeOf(() => unwrapGift(a, dec(21, 1)))).toBe("GIFT_CLOSED");
		expect(
			await codeOf(() =>
				wrapGift(a, { card: "For you", items: spare, paper: "frost" }, dec(22))
			)
		).toBe("OK");
		const parcel = await SecretSantaParcelModel.findOne({
			live: true,
			santaId: a.userId,
		}).lean();
		expect(String(parcel?.recipientId)).toBe(c.userId);
		expect(parcel?.items).toHaveLength(2);
		expect((await census()).size).toBe(total);
		// c kept its recipient: its gift is final. b is out.
		expect(
			await codeOf(() =>
				wrapGift(c, { card: "", items: spareC, paper: "kraft" }, dec(22))
			)
		).toBe("GIFT_CLOSED");
		expect(
			await codeOf(() =>
				wrapGift(b, { card: "", items: [], paper: "kraft" }, dec(22))
			)
		).toBe("GIFT_SIZE");
		const late = await give(b, await makeItem());
		expect(
			await codeOf(() =>
				wrapGift(b, { card: "", items: late, paper: "kraft" }, dec(22))
			)
		).toBe("NOT_MATCHED");
		// After the final time nothing changes any more.
		const again = await give(a, await makeItem());
		expect(
			await codeOf(() =>
				wrapGift(a, { card: "", items: again, paper: "kraft" }, dec(23))
			)
		).toBe("GIFT_CLOSED");
		expect(await inventoryOf(d)).toEqual([]);
	});

	test("opening: not before opening day, once, items land with the recipient", async () => {
		const { event, players } = await matchedEvent(3);
		const [a, b] = (await inCycleOrder(players)) as [SantaActor, SantaActor];
		await inOrder(players, (p) => wrapOne(p, 2));
		const parcel = await SecretSantaParcelModel.findOne({
			santaId: a.userId,
		}).lean();
		const ids = parcel?.items.map((i) => String(i.inventoryItemId)).sort();
		// The deadline job has not run: nothing opens, even on opening day.
		expect(await codeOf(() => openParcel(b, dec(25)))).toBe("NOT_OPEN_YET");
		await runDeadline(event._id, dec(21));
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
		expect((await census()).size).toBe(6);
	});

	test("a wrapped copy keeps its serial and level; its history shows the hold and the gift", async () => {
		const { event, players } = await matchedEvent(3);
		const [a, b, c] = (await inCycleOrder(players)) as [
			SantaActor,
			SantaActor,
			SantaActor,
		];
		const [row] = await give(a, await makeItem(), 1, {
			level: 7,
			serial: 990_001,
		});
		await wrapGift(
			a,
			{ card: "", items: [row as string], paper: "kraft" },
			dec(15)
		);
		await inOrder([b, c], (p) => wrapOne(p));
		await runDeadline(event._id, dec(21));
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
		await inOrder(players, (p) => wrapOne(p));
		await runDeadline(event._id, dec(21));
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
});

describe("cancel", () => {
	test("every wrapped parcel returns to its giver; nothing can be wrapped afterwards", async () => {
		const { event, players } = await matchedEvent(4);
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
			await SecretSantaThreadModel.countDocuments({ closedAt: null })
		).toBe(0);
		expect(
			await codeOf(() =>
				wrapGift(c, { card: "", items: spare, paper: "kraft" }, dec(16, 1))
			)
		).toBe("EVENT_CANCELLED");
		expect(await cancelEvent(event._id, "Again", dec(17))).toEqual({
			cancelled: false,
			returned: 0,
		});
		expect(await SecretSantaBanModel.countDocuments({})).toBe(0);
		expect(await runDeadline(event._id, dec(21))).toEqual({
			status: "skipped",
		});
	});

	test("not once parcels can be opened", async () => {
		const { event, players } = await matchedEvent(3);
		await inOrder(players, (p) => wrapOne(p));
		await runDeadline(event._id, dec(21));
		expect(await cancelEvent(event._id, "Too late", dec(25))).toEqual({
			cancelled: false,
			returned: 0,
		});
		expect(
			await SecretSantaParcelModel.countDocuments({ state: "wrapped" })
		).toBe(3);
	});
});
