// Bans and the games two players meet in: nobody enters the giveaway or joins
// the coinflip of a banned host, so the host's stake stays where it is. A trade ban (#1695) closes the same games. (Local replica set, the shared server test database.)
import { beforeEach, describe, expect, test } from "bun:test";

import {
	BanModel,
	CoinflipModel,
	GiveawayModel,
	LotteryModel,
	TradeBanModel,
} from "@hype/db";

import { createCoinflip, joinCoinflip } from "../coinflip/coinflips";
import { depositToJackpot } from "../coinflip/jackpot";
import { clearInventory, makeStakeItems } from "../coinflip/stake-test-helpers";
import { createGiveaway } from "./giveaway";
import { joinGiveaway } from "./giveaway-join";
import {
	drawDueLotteries,
	ensureOpenLottery,
	type LotteryDoc,
} from "./lottery";
import { buyTickets, contributeItems } from "./lottery-play";
import { verifyLottery } from "./lottery-reads";
import {
	clearCollections,
	codeOf,
	inventoryOf,
	makeUser,
	setupTestDb,
	type TestUser,
} from "./test-helpers";

setupTestDb("pot-bans");
beforeEach(async () => {
	await clearCollections();
	await clearInventory();
	await BanModel.deleteMany({});
	await TradeBanModel.deleteMany({});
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
		const host = await makeUser({ luckycoins: 100 });
		const joiner = await makeUser({ luckycoins: 100 });
		const created = await createCoinflip(host, 1, 100);
		const hostBan = await banRow(host);
		expect(await codeOf(joinCoinflip(joiner, created.number, 100))).toBe(
			"PARTNER_BANNED"
		);
		await BanModel.deleteOne({ _id: hostBan._id });
		await banRow(joiner);
		expect(await codeOf(joinCoinflip(joiner, created.number, 100))).toBe(
			"BANNED"
		);
		const cf = await CoinflipModel.findOne({ number: created.number }).lean();
		expect(cf?.participantId ?? null).toBeNull();
	});
});

describe("a trade ban", () => {
	const tradeBan = (who: TestUser) =>
		TradeBanModel.create({
			createdAt: new Date(),
			expiresAt: null,
			issuedById: who.userId,
			reason: "Scamming",
			steamId: who.steamId,
			userId: who.userId,
		});

	test("closes the host's giveaway and coinflip, and lifting it opens them", async () => {
		const host = await makeUser({ luckycoins: 100 });
		const other = await makeUser({ luckycoins: 100 });
		const g = await createGiveaway(host, {
			durationSec: 3600,
			itemIds: await makeStakeItems(host, [1000]),
			maxEntries: 0,
			message: "hello",
			title: "Free stuff",
		});
		const flip = await createCoinflip(host, 1, 100);
		const row = await tradeBan(host);
		expect(await codeOf(joinGiveaway(other, g.id))).toBe("PARTNER_BANNED");
		expect(await codeOf(joinCoinflip(other, flip.number, 100))).toBe(
			"PARTNER_BANNED"
		);
		await TradeBanModel.updateOne(
			{ _id: row._id },
			{ $set: { liftedAt: new Date() } }
		);
		expect(await codeOf(joinGiveaway(other, g.id))).toBe("OK");
	});

	test("the player opens and joins no game", async () => {
		const host = await makeUser({ luckycoins: 100 });
		const player = await makeUser({ luckycoins: 100 });
		const flip = await createCoinflip(host, 1, 100);
		const mine = await makeStakeItems(player, [1000]);
		await tradeBan(player);
		for (const attempt of [
			() => joinCoinflip(player, flip.number, 100),
			() => createCoinflip(player, 1, 100),
			() =>
				createGiveaway(player, {
					durationSec: 3600,
					itemIds: mine,
					maxEntries: 0,
					message: "hello",
					title: "Free stuff",
				}),
			() => depositToJackpot(player, 1, 100),
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one refusal at a time
			expect(await codeOf(attempt())).toBe("TRADE_BANNED");
		}
	});
});

describe("the lottery draw", () => {
	/** An open lottery with one item in the pot, and `owners` with 3 tickets each. */
	async function lotteryOf(...owners: TestUser[]) {
		const lottery = await ensureOpenLottery();
		const lotteryId = String(lottery._id);
		const giver = await makeUser();
		await contributeItems(giver, {
			itemIds: await makeStakeItems(giver, [1000]),
			lotteryId,
		});
		for (const [i, owner] of owners.entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: one buyer after the other
			await buyTickets(owner, { amount: 3, lotteryId, start: 1 + i * 3 });
		}
		return lottery;
	}
	const draw = async (lottery: LotteryDoc) => {
		await LotteryModel.updateOne(
			{ _id: lottery._id },
			{ $set: { drawAt: new Date(Date.now() - 1000) } }
		);
		const { drawn } = await drawDueLotteries();
		return drawn[0];
	};

	test("the tickets of banned players are out, and the proof still fits", async () => {
		const banned = await makeUser({ luckycoins: 3 });
		const traderBanned = await makeUser({ luckycoins: 3 });
		const player = await makeUser({ luckycoins: 3 });
		const lottery = await lotteryOf(banned, traderBanned, player);
		await banRow(banned);
		await TradeBanModel.create({
			createdAt: new Date(),
			expiresAt: null,
			issuedById: player.userId,
			reason: "Scamming",
			steamId: traderBanned.steamId,
			userId: traderBanned.userId,
		});
		expect((await draw(lottery))?.winner?.userId).toBe(player.id);
		expect(await inventoryOf(player.userId)).toHaveLength(1);
		const proof = await verifyLottery(lottery.serverSeedHash);
		expect(proof).toMatchObject({ ticketCount: 3, valid: true });
		// Their tickets are 7, 8 and 9: the index counts among those three.
		const index = "winningIndex" in proof ? (proof.winningIndex ?? -1) : -1;
		expect(proof).toMatchObject({ winningTicket: 7 + index });
	});

	test("with only banned players the pot goes to the next lottery", async () => {
		const banned = await makeUser({ luckycoins: 3 });
		const lottery = await lotteryOf(banned);
		await banRow(banned);
		expect((await draw(lottery))?.winner).toBeNull();
		expect(await inventoryOf(banned.userId)).toHaveLength(0);
		const next = await LotteryModel.findOne({ status: "open" }).lean();
		expect(next).toMatchObject({ itemCount: 1, pot: 1000 });
	});
});
