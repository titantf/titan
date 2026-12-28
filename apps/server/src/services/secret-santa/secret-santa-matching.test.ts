// Secret Santa: rolling matching (pairs never change), the last match when
// joining closes, and reopening an event cancelled under the old rules.
import { beforeEach, describe, expect, test } from "bun:test";

import { defaultSantaSchedule } from "@hype/contracts/secret-santa";
import {
	BlockModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	SecretSantaEntryModel,
	SecretSantaEventModel,
	SecretSantaParcelModel,
} from "@hype/db";

import type { SantaActor } from "./common";
import { openParcel } from "./delivery";
import { cycleApart, finalMatch, matchWaiting } from "./matching";
import { reviveLegacyEvent } from "./revive";
import { stageOf } from "./schedule";
import {
	census,
	dec,
	entryOf,
	inOrder,
	inventoryOf,
	loadEvent,
	openEvent,
	recipients,
	setupSantaDb,
	upTo,
	wipe,
	wrapOne,
} from "./test-helpers";

setupSantaDb();
beforeEach(wipe);

/** Every matched player gives once and receives once, never to themselves. */
async function expectCycles(count: number): Promise<Map<string, string>> {
	const next = await recipients();
	expect(next.size).toBe(count);
	expect(new Set(next.values()).size).toBe(count);
	const santaOf = new Map([...next].map(([santa, to]) => [to, santa]));
	for (const [santa, recipient] of next) {
		expect(recipient).not.toBe(santa);
		expect(next.has(recipient)).toBe(true);
	}
	const entries = await SecretSantaEntryModel.find({ state: "matched" }).lean();
	for (const entry of entries) {
		expect(String(entry.santaId)).toBe(
			santaOf.get(String(entry.userId)) as string
		);
	}
	return next;
}

describe("rolling matching", () => {
	test("one waiting giver waits; the second makes a pair; pairs never change", async () => {
		const { event, players } = await openEvent(5);
		const [a, b, c, d, e] = players as [
			SantaActor,
			SantaActor,
			SantaActor,
			SantaActor,
			SantaActor,
		];
		await wrapOne(a);
		expect(await matchWaiting(event._id, dec(5))).toBe(0);
		expect((await entryOf(a))?.state).toBe("waiting");
		await wrapOne(b);
		expect(await matchWaiting(event._id, dec(5, 1))).toBe(2);
		const first = await expectCycles(2);
		expect(first.get(a.userId)).toBe(b.userId);
		expect(first.get(b.userId)).toBe(a.userId);
		const parcel = await SecretSantaParcelModel.findOne({
			santaId: a.userId,
		}).lean();
		expect(String(parcel?.recipientId)).toBe(b.userId);
		await inOrder([c, d, e], (p) => wrapOne(p, 1, dec(6)));
		expect(await matchWaiting(event._id, dec(6, 1))).toBe(3);
		const second = await expectCycles(5);
		expect(second.get(a.userId)).toBe(b.userId);
		expect(second.get(b.userId)).toBe(a.userId);
		expect(
			await NotificationModel.countDocuments({ type: "santa.matched" })
		).toBe(5);
		// Nothing left to do: running again changes nothing.
		expect(await matchWaiting(event._id, dec(6, 2))).toBe(0);
		expect(await recipients()).toEqual(second);
	});

	test("concurrent runs match each giver once", async () => {
		const { event, players } = await openEvent(8);
		await inOrder(players, (p) => wrapOne(p));
		const runs = await Promise.allSettled(
			upTo(4).map(() => matchWaiting(event._id, dec(5, 1)))
		);
		let matched = 0;
		for (const run of runs) {
			matched += run.status === "fulfilled" ? run.value : 0;
		}
		expect(matched).toBe(8);
		await expectCycles(8);
		expect(
			await NotificationModel.countDocuments({ type: "santa.matched" })
		).toBe(8);
		expect((await census()).size).toBe(8);
	});

	test("nothing is matched before joining opens or after it closes", async () => {
		const { event, players } = await openEvent(2);
		await inOrder(players, (p) => wrapOne(p));
		expect(await matchWaiting(event._id, dec(24, 23))).toBe(0);
		const early = new Date(Date.UTC(2026, 10, 30, 23, 59));
		expect(await matchWaiting(event._id, early)).toBe(0);
		expect((await recipients()).size).toBe(0);
	});
});

describe("players kept apart by a block (#4424)", () => {
	const block = (by: SantaActor, blocked: SantaActor) =>
		BlockModel.create({
			blockedId: new mongoose.Types.ObjectId(blocked.userId),
			blockerId: new mongoose.Types.ObjectId(by.userId),
		});

	test("a cycle never puts the two next to each other", () => {
		const apart = new Map([
			["a", new Set(["b"])],
			["b", new Set(["a"])],
		]);
		expect(cycleApart(["a", "b"], 2026, apart)).toEqual([]);
		// Three players are all next to each other: one of the two waits.
		const three = cycleApart(["a", "b", "c"], 2026, apart);
		expect(three).toHaveLength(2);
		expect(three).toContain("c");
		for (const _ of upTo(20)) {
			const order = cycleApart(["a", "b", "c", "d"], 2026, apart);
			expect(order).toHaveLength(4);
			expect(Math.abs(order.indexOf("a") - order.indexOf("b"))).toBe(2);
		}
	});

	test("two of them wait, and at the end both gifts go back", async () => {
		const { event, players } = await openEvent(2);
		const [a, b] = players as [SantaActor, SantaActor];
		await block(a, b);
		await inOrder(players, (p) => wrapOne(p));
		expect(await matchWaiting(event._id, dec(5, 1))).toBe(0);
		expect((await entryOf(b))?.state).toBe("waiting");
		const back = { inserted: 0, matched: 0, returned: 1 };
		expect(await finalMatch(event._id, dec(24, 23))).toEqual(back);
		expect(await finalMatch(event._id, dec(24, 23, 1))).toEqual(back);
		expect(await inventoryOf(a)).toHaveLength(1);
		expect(await inventoryOf(b)).toHaveLength(1);
	});

	test("the last one gets no place next to a player they blocked", async () => {
		const { event, players } = await openEvent(5);
		const [a, b, c, d, late] = players as [
			SantaActor,
			SantaActor,
			SantaActor,
			SantaActor,
			SantaActor,
		];
		await inOrder([a, b, c, d], (p) => wrapOne(p));
		expect(await matchWaiting(event._id, dec(5))).toBe(4);
		await block(late, a);
		await wrapOne(late, 1, dec(24, 22));
		expect((await finalMatch(event._id, dec(24, 23)))?.inserted).toBe(1);
		const next = await expectCycles(5);
		expect(next.get(late.userId)).not.toBe(a.userId);
		expect(next.get(a.userId)).not.toBe(late.userId);
	});
});

describe("the last match", () => {
	test("waits for the close, then pairs whoever is still waiting", async () => {
		const { event, players } = await openEvent(3);
		await inOrder(players, (p) => wrapOne(p));
		expect(await finalMatch(event._id, dec(24, 22, 59))).toBeNull();
		expect(await finalMatch(event._id, dec(24, 23))).toEqual({
			inserted: 0,
			matched: 3,
			returned: 0,
		});
		await expectCycles(3);
		const stored = await loadEvent();
		expect(stored.finalizedAt).toEqual(dec(24, 23));
		expect(stageOf(stored, dec(24, 23, 30))).toBe("waiting");
		// Again: nothing changes and the first close time stays.
		expect(await finalMatch(event._id, dec(24, 23, 1))).toEqual({
			inserted: 0,
			matched: 0,
			returned: 0,
		});
		expect((await loadEvent()).finalizedAt).toEqual(dec(24, 23));
	});

	test("a lone giver is slotted into an existing cycle", async () => {
		const { event, players } = await openEvent(4);
		const [a, b, c, late] = players as [
			SantaActor,
			SantaActor,
			SantaActor,
			SantaActor,
		];
		await inOrder([a, b, c], (p) => wrapOne(p));
		expect(await matchWaiting(event._id, dec(5))).toBe(3);
		const before = await recipients();
		await wrapOne(late, 1, dec(24, 22));
		expect(await finalMatch(event._id, dec(24, 23))).toEqual({
			inserted: 1,
			matched: 0,
			returned: 0,
		});
		const after = await expectCycles(4);
		// Exactly one link changed: A -> B became A -> late -> B.
		const changed = [...before].filter(
			([santa, recipient]) => after.get(santa) !== recipient
		);
		expect(changed).toHaveLength(1);
		const [giver, oldRecipient] = changed[0] as [string, string];
		expect(after.get(giver)).toBe(late.userId);
		expect(after.get(late.userId)).toBe(oldRecipient);
		const parcel = await SecretSantaParcelModel.findOne({
			live: true,
			santaId: giver,
		}).lean();
		expect(String(parcel?.recipientId)).toBe(late.userId);
		const lateParcel = await SecretSantaParcelModel.findOne({
			live: true,
			santaId: late.userId,
		}).lean();
		expect(String(lateParcel?.recipientId)).toBe(oldRecipient);
	});

	test("a matched player who deleted their account does not stop the last match", async () => {
		const { event, players } = await openEvent(3);
		const [a, gone, late] = players as [SantaActor, SantaActor, SantaActor];
		await inOrder([a, gone], (p) => wrapOne(p));
		expect(await matchWaiting(event._id, dec(5))).toBe(2);
		// What the deletion removes (../core/account-data): the parcels stay.
		await ProfileModel.deleteOne({ userId: gone.userId });
		await SecretSantaEntryModel.deleteOne({ userId: gone.userId });
		const rows = await wrapOne(late, 1, dec(24, 22));
		expect(await finalMatch(event._id, dec(24, 23))).toEqual({
			inserted: 0,
			matched: 0,
			returned: 1,
		});
		expect((await loadEvent()).finalizedAt).toEqual(dec(24, 23));
		expect(await inventoryOf(late)).toEqual([...rows].sort());
		// The gift of the deleted player can be opened.
		await openParcel(a, dec(25));
		expect(await inventoryOf(a)).toHaveLength(1);
	});

	test("a lone giver with no cycle gets the gift back", async () => {
		const { event, players } = await openEvent(1);
		const [solo] = players as [SantaActor];
		const rows = await wrapOne(solo);
		expect(await inventoryOf(solo)).toEqual([]);
		expect(await finalMatch(event._id, dec(24, 23))).toEqual({
			inserted: 0,
			matched: 0,
			returned: 1,
		});
		expect(await inventoryOf(solo)).toEqual([...rows].sort());
		expect((await entryOf(solo))?.state).toBe("returned");
		expect(
			await SecretSantaParcelModel.countDocuments({ state: "wrapped" })
		).toBe(0);
		expect(await NotificationModel.countDocuments({ type: "santa.solo" })).toBe(
			1
		);
	});
});

describe("reopening an event cancelled under the old rules", () => {
	const legacy = (extra: Record<string, unknown> = {}) => ({
		_id: new mongoose.Types.ObjectId(),
		cancelledAt: dec(12),
		cancelReason: "Fewer than 3 players confirmed.",
		confirmClosesAt: dec(12),
		createdAt: dec(1),
		deliverAt: dec(31),
		giftDeadlineAt: dec(21),
		minItemValueCents: 27_000,
		opensAt: dec(25),
		signupClosesAt: dec(11),
		signupOpensAt: dec(1),
		status: "cancelled",
		updatedAt: dec(12),
		year: 2026,
		...extra,
	});

	test("goes back to open on the new schedule; old sign-ups are cleared and told", async () => {
		const event = legacy();
		await SecretSantaEventModel.collection.insertOne(event);
		await SecretSantaEntryModel.collection.insertMany(
			upTo(2).map((i) => ({
				eventId: event._id,
				state: "signed_up",
				steamId: `7656119800000000${i}`,
				userId: new mongoose.Types.ObjectId(),
			}))
		);
		expect(await reviveLegacyEvent(dec(18))).toEqual({
			cleared: 2,
			returned: 0,
			year: 2026,
		});
		const raw = await SecretSantaEventModel.collection.findOne({
			_id: event._id,
		});
		const schedule = defaultSantaSchedule(2026);
		expect(raw?.status).toBe("active");
		expect(raw?.signupClosesAt).toEqual(new Date(schedule.signupClosesAt));
		expect(raw?.deliverAt).toEqual(new Date(schedule.deliverAt));
		expect(raw?.minItemValueCents).toBe(27_000);
		for (const gone of ["cancelReason", "confirmClosesAt", "giftDeadlineAt"]) {
			expect(Boolean(raw && gone in raw)).toBe(false);
		}
		expect(await SecretSantaEntryModel.countDocuments({})).toBe(0);
		expect(
			await NotificationModel.countDocuments({ type: "santa.reopened" })
		).toBe(2);
		expect(stageOf(await loadEvent(), dec(18))).toBe("join");
		// Only once.
		expect(await reviveLegacyEvent(dec(18, 1))).toBeNull();
	});

	test("an event staff cancelled is left alone, and nothing happens after the close", async () => {
		await SecretSantaEventModel.collection.insertOne(
			legacy({
				cancelledById: new mongoose.Types.ObjectId(),
				cancelReason: "Staff call",
			})
		);
		expect(await reviveLegacyEvent(dec(18))).toBeNull();
		await wipe();
		await SecretSantaEventModel.collection.insertOne(legacy());
		expect(await reviveLegacyEvent(dec(24, 23))).toBeNull();
		expect((await loadEvent()).status).toBe("cancelled");
	});
});
