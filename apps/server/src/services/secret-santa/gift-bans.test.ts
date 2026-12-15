// Bans and the Secret Santa gift: a giver with a site ban wraps nothing (the
// shared transfer check, ../market/transfer-guard.ts). The recipient's state
// never blocks a giver: the recipient was drawn, not chosen.
import { beforeEach, describe, expect, test } from "bun:test";

import { BanModel, SecretSantaParcelModel } from "@hype/db";

import type { SantaActor } from "./common";
import { wrapGift } from "./parcels";
import {
	dec,
	give,
	inCycleOrder,
	inventoryOf,
	makeItem,
	matchedEvent,
	setupSantaDb,
	wipe,
} from "./test-helpers";

setupSantaDb();
beforeEach(async () => {
	await wipe();
	await BanModel.deleteMany({});
});

const banRow = (who: SantaActor) =>
	BanModel.create({
		lengthSeconds: 0,
		permanent: true,
		reason: "Cheating",
		steamId: who.steamId,
	});

describe("the gift and site bans", () => {
	test("a banned giver wraps nothing; a banned recipient does not block the giver", async () => {
		const { players } = await matchedEvent(3);
		const [a, b] = (await inCycleOrder(players)) as [SantaActor, SantaActor];
		const mine = await give(a, await makeItem());
		const gift = { card: "", items: mine, paper: "kraft" as const };
		const row = await banRow(a);
		await expect(wrapGift(a, gift, dec(15))).rejects.toMatchObject({
			code: "BANNED",
			status: 403,
		});
		expect(await inventoryOf(a)).toHaveLength(1);
		expect(await SecretSantaParcelModel.countDocuments({})).toBe(0);
		// `a` gives to `b`: a ban of `b` leaves `a` free to meet the deadline.
		await BanModel.deleteOne({ _id: row._id });
		await banRow(b);
		await wrapGift(a, gift, dec(15));
		expect(await SecretSantaParcelModel.countDocuments({ live: true })).toBe(1);
	});
});
