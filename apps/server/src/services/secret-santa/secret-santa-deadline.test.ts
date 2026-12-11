// Secret Santa when gift submissions close: grinches and their ban, the
// re-link, and the invariant checked on random events: with two or more givers
// every giver receives exactly one parcel and no grinch receives any, no
// parcel is delivered twice or lost, and the item count never changes.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	NotificationModel,
	SecretSantaBanModel,
	SecretSantaParcelModel,
	SecretSantaThreadModel,
} from "@hype/db";

import type { SantaActor } from "./common";
import { runDeadline } from "./deadline";
import { openParcel } from "./delivery";
import {
	census,
	codeOf,
	dec,
	entryOf,
	inCycleOrder,
	inOrder,
	inventoryOf,
	matchedEvent,
	setupSantaDb,
	upTo,
	wipe,
	wrapOne,
} from "./test-helpers";

setupSantaDb();
beforeEach(wipe);

describe("deadline", () => {
	test("a matched player who wrapped nothing is a grinch: banned 3 years, receives nothing", async () => {
		const { event, players } = await matchedEvent(4);
		const [a, b, c, d] = await inCycleOrder(players);
		// a → b → c → d → a. b gives nothing.
		await inOrder([a, c, d] as SantaActor[], (p) => wrapOne(p));
		expect(await runDeadline(event._id, dec(20, 23, 59))).toEqual({
			status: "skipped",
		});
		expect(await runDeadline(event._id, dec(21))).toEqual({
			givers: 3,
			grinches: 1,
			rematched: 1,
			solo: false,
			status: "relinked",
		});
		expect((await entryOf(b as SantaActor))?.state).toBe("grinch");
		const ban = await SecretSantaBanModel.findOne({ userId: b?.userId }).lean();
		expect(ban?.expiresAt.toISOString()).toBe("2029-12-21T00:00:00.000Z");
		// a's parcel was for b: it moves on to c. Nothing points at the grinch.
		const parcels = await SecretSantaParcelModel.find({
			state: "wrapped",
		}).lean();
		const to = new Map(
			parcels.map((p) => [String(p.santaId), String(p.recipientId)])
		);
		expect(to.get(a?.userId as string)).toBe(c?.userId as string);
		expect(to.get(c?.userId as string)).toBe(d?.userId as string);
		expect(to.get(d?.userId as string)).toBe(a?.userId as string);
		expect([...to.values()]).not.toContain(b?.userId);
		expect((await entryOf(a as SantaActor))?.rematchedAt).toEqual(dec(21));
		expect((await entryOf(c as SantaActor))?.rematchedAt).toBeUndefined();
		expect(String((await entryOf(c as SantaActor))?.santaId)).toBe(
			a?.userId as string
		);
		// The grinch's chats are closed, the new pair has its own.
		const closed = await SecretSantaThreadModel.find({
			closedAt: { $ne: null },
		}).lean();
		expect(closed).toHaveLength(2);
		expect(
			await SecretSantaThreadModel.countDocuments({
				closedAt: null,
				recipientId: c?.userId,
				santaId: a?.userId,
			})
		).toBe(1);
		const texts = await NotificationModel.find({
			type: "santa.rematched",
		}).lean();
		expect(texts).toHaveLength(1);
		expect(texts[0]?.message).toContain("Your gift now goes to");
		expect(
			await NotificationModel.countDocuments({ type: "santa.grinch" })
		).toBe(1);
		// A second run changes nothing.
		expect(await runDeadline(event._id, dec(21, 0, 5))).toEqual({
			status: "skipped",
		});
		expect(await SecretSantaBanModel.countDocuments({})).toBe(1);
	});

	test("one giver: the parcel comes back; no giver: the event ends quietly", async () => {
		const { event, players } = await matchedEvent(3);
		const [only] = players as [SantaActor];
		const rows = await wrapOne(only, 2);
		expect(await runDeadline(event._id, dec(21))).toMatchObject({
			givers: 1,
			grinches: 2,
			solo: true,
		});
		expect(await inventoryOf(only)).toEqual([...rows].sort());
		expect((await entryOf(only))?.state).toBe("solo");
		expect(
			await SecretSantaParcelModel.countDocuments({ state: "wrapped" })
		).toBe(0);
		expect(
			await SecretSantaBanModel.countDocuments({ userId: only.userId })
		).toBe(0);
		expect(await NotificationModel.countDocuments({ type: "santa.solo" })).toBe(
			1
		);
		await wipe();
		const empty = await matchedEvent(3);
		expect(await runDeadline(empty.event._id, dec(21))).toMatchObject({
			givers: 0,
			grinches: 3,
			solo: false,
		});
		expect(await SecretSantaParcelModel.countDocuments({})).toBe(0);
	});

	test("random events: every giver gets exactly one parcel, no grinch gets any, items are conserved", async () => {
		let seed = 97;
		const rand = (n: number) => {
			seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
			return seed % n;
		};
		await inOrder(upTo(8), async (round) => {
			await wipe();
			const size = 3 + rand(8);
			const { event, players } = await matchedEvent(size);
			const givers = players.filter(() => rand(10) < (round === 0 ? 10 : 6));
			await inOrder(givers, (p) => wrapOne(p, 1 + rand(3)));
			const total = (await census()).size;
			await runDeadline(event._id, dec(21));
			expect((await census()).size).toBe(total);
			const giverIds = new Set(givers.map((g) => g.userId));
			// Everyone tries to open, twice (the second is a double click).
			await inOrder(players, async (p) => {
				await codeOf(() => openParcel(p, dec(25)));
				await codeOf(() => openParcel(p, dec(25, 0, 1)));
			});
			const opened = await SecretSantaParcelModel.find({
				state: "opened",
			}).lean();
			const received = new Map<string, number>();
			for (const parcel of opened) {
				const to = String(parcel.recipientId);
				received.set(to, (received.get(to) ?? 0) + 1);
				expect(giverIds.has(to)).toBe(true);
				expect(String(parcel.santaId)).not.toBe(to);
			}
			if (givers.length >= 2) {
				expect(opened).toHaveLength(givers.length);
				for (const giver of givers) {
					expect(received.get(giver.userId)).toBe(1);
				}
			} else {
				expect(opened).toHaveLength(0);
			}
			expect(
				await SecretSantaParcelModel.countDocuments({ state: "wrapped" })
			).toBe(0);
			// Every copy is in an inventory again, each exactly once.
			const after = await census();
			expect(after.size).toBe(total);
			expect(
				[...after.values()].every((place) => place.startsWith("inv:"))
			).toBe(true);
			const grinches = players.filter((p) => !giverIds.has(p.userId));
			await inOrder(grinches, async (g) => {
				expect(await inventoryOf(g)).toEqual([]);
			});
			expect(await SecretSantaBanModel.countDocuments({})).toBe(
				givers.length === size ? 0 : grinches.length
			);
		});
	});
});
