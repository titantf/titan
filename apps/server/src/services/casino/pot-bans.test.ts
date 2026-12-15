// Bans and the item games two players meet in: nobody enters the giveaway or
// joins the coinflip of a banned host, so the host's items stay where they
// are. (Local replica set, the shared server test database.)
import { beforeEach, describe, expect, test } from "bun:test";

import { BanModel, CoinflipModel, GiveawayModel } from "@hype/db";

import { createCoinflip, joinCoinflip } from "../coinflip/coinflips";
import { clearInventory, makeStakeItems } from "../coinflip/stake-test-helpers";
import { createGiveaway } from "./giveaway";
import { joinGiveaway } from "./giveaway-join";
import {
	clearCollections,
	codeOf,
	makeUser,
	setupTestDb,
	type TestUser,
} from "./test-helpers";

setupTestDb("pot-bans");
beforeEach(async () => {
	await clearCollections();
	await clearInventory();
	await BanModel.deleteMany({});
});

const banRow = (who: TestUser, until?: Date) =>
	BanModel.create({
		expiresAt: until,
		lengthSeconds: until ? 3600 : 0,
		permanent: !until,
		reason: "Cheating",
		steamId: who.steamId,
	});

describe("a banned host", () => {
	test("nobody enters their giveaway; after the ban ends it is open again", async () => {
		const host = await makeUser();
		const entrant = await makeUser();
		const g = await createGiveaway(host, {
			durationSec: 3600,
			itemIds: await makeStakeItems(host, [1000]),
			maxEntries: 0,
			message: "hello",
			title: "Free stuff",
		});
		const row = await banRow(host, new Date(Date.now() + 3_600_000));
		expect(await codeOf(joinGiveaway(entrant, g.id))).toBe("PARTNER_BANNED");
		expect((await GiveawayModel.findById(g.id).lean())?.entryCount).toBe(0);
		await BanModel.updateOne(
			{ _id: row._id },
			{ $set: { revokedAt: new Date() } }
		);
		expect(await codeOf(joinGiveaway(entrant, g.id))).toBe("OK");
	});

	test("nobody joins their coinflip, and a banned player joins none", async () => {
		const host = await makeUser();
		const joiner = await makeUser();
		const [stake] = await makeStakeItems(host, [1000]);
		const created = await createCoinflip(host, 1, [stake as string]);
		const [mine] = await makeStakeItems(joiner, [1000]);
		const hostBan = await banRow(host);
		expect(
			await codeOf(joinCoinflip(joiner, created.number, [mine as string]))
		).toBe("PARTNER_BANNED");
		await BanModel.deleteOne({ _id: hostBan._id });
		await banRow(joiner);
		expect(
			await codeOf(joinCoinflip(joiner, created.number, [mine as string]))
		).toBe("BANNED");
		const cf = await CoinflipModel.findOne({ number: created.number }).lean();
		expect(cf?.participantId ?? null).toBeNull();
	});
});
