// Lottery economy tests (local replica set, this process's shared hype_test_server_p<pid> database).
import { beforeEach, describe, expect, spyOn, test } from "bun:test";

import {
	BankItemModel,
	CoinflipModel,
	FoundEntryModel,
	JackpotModel,
	LedgerEntryModel,
	LotteryItemModel,
	LotteryModel,
	LotteryTicketModel,
	mongoose,
	NotificationModel,
	ProfileModel,
} from "@hype/db";
import { credit } from "@hype/db/lib/wallet";

import { job as drawLotteryJob } from "../../jobs/draw-lottery";
import { runJob } from "../../jobs/runner";
import { warnedBy } from "../../testing/warned";
import { createCoinflip } from "../coinflip/coinflips";
import { depositToJackpot, ensureCurrentRound } from "../coinflip/jackpot";
import { giveTestTradeBan } from "../commerce/testing/trade-standing";
import { lotteryReportText } from "./common";
import { CasinoError } from "./errors";
import {
	drawDueLotteries,
	ensureOpenLottery,
	lotteryWinningIndex,
	resetLuckyCoins,
} from "./lottery";
import { buyRandomTickets } from "./lottery-batch";
import { buyTickets, contributeItems } from "./lottery-play";
import { lotteryHistory, lowestGap } from "./lottery-reads";
import {
	clearCollections,
	codeOf,
	heldRowsOf,
	inventoryOf,
	makeStakeItems,
	makeUser,
	profileOf,
	setupTestDb,
} from "./test-helpers";

setupTestDb("lottery");
beforeEach(clearCollections);

const forceDue = (lotteryId: mongoose.Types.ObjectId) =>
	LotteryModel.updateOne(
		{ _id: lotteryId },
		{ $set: { drawAt: new Date(Date.now() - 1000) } }
	);

test("the daily report in Discord counts one ticket as one", () => {
	const lottery = { drawAt: new Date(0), number: 7, pot: 5000 };
	expect(lotteryReportText({ ...lottery, ticketCount: 1 })).toStartWith(
		"Lottery #7 currently has $50 with a total of 1 ticket. Earn"
	);
	expect(lotteryReportText({ ...lottery, ticketCount: 1204 })).toContain(
		"with a total of 1,204 tickets."
	);
});

describe("tickets", () => {
	test("buys consecutive tickets, skips taken numbers, charges 1 coin each", async () => {
		const a = await makeUser({ luckycoins: 10 });
		const b = await makeUser({ luckycoins: 10 });
		const lottery = await ensureOpenLottery();
		await buyTickets(a, {
			amount: 3,
			lotteryId: String(lottery._id),
			start: 2,
		});
		const res = await buyTickets(b, {
			amount: 5,
			lotteryId: String(lottery._id),
			start: 1,
		});
		expect(res.purchased).toEqual([1, 5]);
		expect(res.taken).toEqual([2, 3, 4]);
		expect((await profileOf(b.id))?.luckycoins).toBe(8);
		expect(await lowestGap(lottery._id)).toBe(5);
		await expect(
			buyTickets(a, { amount: 1, lotteryId: String(lottery._id), start: 0 })
		).rejects.toBeInstanceOf(CasinoError);
		const ledger = await LedgerEntryModel.findOne({ userId: b.userId }).lean();
		expect(ledger?.refId).toBe(String(lottery._id));
	});

	test("concurrency: 10 parallel purchases with coins for 1 → exactly 1 succeeds", async () => {
		const user = await makeUser({ luckycoins: 1 });
		const lottery = await ensureOpenLottery();
		const results = await Promise.all(
			Array.from({ length: 10 }, (_, i) =>
				codeOf(
					buyTickets(user, {
						amount: 1,
						lotteryId: String(lottery._id),
						start: 100 + i,
					})
				)
			)
		);
		expect(results.filter((r) => r === "OK")).toHaveLength(1);
		expect((await profileOf(user.id))?.luckycoins).toBe(0);
		expect(await LotteryTicketModel.countDocuments({})).toBe(1);
	});

	test("concurrency: two buyers of the same number → one owner, one charge", async () => {
		const [a, b] = await Promise.all([
			makeUser({ luckycoins: 5 }),
			makeUser({ luckycoins: 5 }),
		]);
		const lottery = await ensureOpenLottery();
		const input = { amount: 1, lotteryId: String(lottery._id), start: 7 };
		const [ra, rb] = await Promise.all([
			buyTickets(a, input),
			buyTickets(b, input),
		]);
		expect(ra.purchased.length + rb.purchased.length).toBe(1);
		const coins =
			((await profileOf(a.id))?.luckycoins ?? 0) +
			((await profileOf(b.id))?.luckycoins ?? 0);
		expect(coins).toBe(9);
	});
});

describe("contributions", () => {
	test("holds inventory items; a double contribution of the same item fails", async () => {
		const user = await makeUser();
		const [item] = await makeStakeItems(user, [1234]);
		const lottery = await ensureOpenLottery();
		const input = {
			itemIds: [item as string],
			lotteryId: String(lottery._id),
		};
		const results = await Promise.all([
			codeOf(contributeItems(user, input)),
			codeOf(contributeItems(user, input)),
		]);
		expect(results.sort()).toEqual(["ITEM_UNAVAILABLE", "OK"]);
		const after = await LotteryModel.findById(lottery._id).lean();
		expect(after?.pot).toBe(1234);
		expect(await inventoryOf(user.userId)).toHaveLength(0);
		const held = await heldRowsOf(lottery._id);
		expect(held).toHaveLength(1);
		expect(String(held[0]?.userId)).toBe(user.id);
	});

	test("a player with a trade ban puts nothing in", async () => {
		const user = await makeUser();
		const itemIds = await makeStakeItems(user, [1234]);
		const lottery = await ensureOpenLottery();
		await giveTestTradeBan(user.userId, user.steamId);
		expect(
			await codeOf(
				contributeItems(user, { itemIds, lotteryId: String(lottery._id) })
			)
		).toBe("TRADE_BANNED");
		expect(await inventoryOf(user.userId)).toHaveLength(1);
	});
});

describe("draw", () => {
	test("the draw time ends the sale, also while the draw has not run yet", async () => {
		const user = await makeUser({ luckycoins: 5 });
		const itemIds = await makeStakeItems(user, [500]);
		const lottery = await ensureOpenLottery();
		const lotteryId = String(lottery._id);
		await buyTickets(user, { amount: 1, lotteryId, start: 1 });
		await forceDue(lottery._id);
		const late = [
			await codeOf(buyTickets(user, { amount: 1, lotteryId, start: 2 })),
			await codeOf(buyRandomTickets(user, { count: 1, lotteryId })),
			await codeOf(contributeItems(user, { itemIds, lotteryId })),
		];
		expect(late).toEqual(["LOTTERY_ENDED", "LOTTERY_ENDED", "LOTTERY_ENDED"]);
		expect((await profileOf(user.id))?.luckycoins).toBe(4);
		expect(await inventoryOf(user.userId)).toHaveLength(1);
		expect(await LotteryTicketModel.countDocuments({})).toBe(1);
		expect(await LotteryModel.findById(lottery._id).lean()).toMatchObject({
			itemCount: 0,
			status: "open",
			ticketCount: 1,
		});
		// An outage over the draw time ends with the draw, not an hour later.
		expect(drawLotteryJob.runOnStart).toBe(true);
	});

	test("provably fair winner gets the items in their inventory, coins reset, idempotent", async () => {
		const host = await makeUser();
		const items = await makeStakeItems(host, [500, 700]);
		const players = await Promise.all([
			makeUser({ luckycoins: 3 }),
			makeUser({ luckycoins: 3 }),
		]);
		const lottery = await ensureOpenLottery();
		await contributeItems(host, {
			itemIds: items,
			lotteryId: String(lottery._id),
		});
		await buyTickets(players[0] as { id: string }, {
			amount: 2,
			lotteryId: String(lottery._id),
			start: 1,
		});
		await buyTickets(players[1] as { id: string }, {
			amount: 1,
			lotteryId: String(lottery._id),
			start: 3,
		});
		await forceDue(lottery._id);

		const first = await drawDueLotteries();
		expect(first.drawn).toHaveLength(1);
		expect(first.resetFailures).toBe(0);
		const second = await drawDueLotteries();
		expect(second.drawn).toHaveLength(0);

		const drawn = await LotteryModel.findById(lottery._id)
			.select("+serverSeed")
			.lean();
		if (!drawn) {
			throw new Error("missing");
		}
		const idx = lotteryWinningIndex(
			drawn.serverSeed,
			drawn.clientSeed,
			drawn.number,
			3
		);
		expect(drawn.winningTicket).toBe(idx + 1);
		expect(drawn.luckyCoinsResetAt).toBeTruthy();
		const winnerId = String(drawn.winnerId);
		expect(await inventoryOf(winnerId)).toHaveLength(2);
		expect(await FoundEntryModel.countDocuments({ userId: winnerId })).toBe(2);
		expect(await heldRowsOf(lottery._id)).toHaveLength(0);
		expect(await BankItemModel.countDocuments({ deleted: true })).toBe(2);
		for (const p of players) {
			// biome-ignore lint/performance/noAwaitInLoops: test assertions
			expect((await profileOf(p.id))?.luckycoins).toBe(0);
		}
		expect(await LotteryModel.countDocuments({ status: "open" })).toBe(1);
		const history = await lotteryHistory({ limit: 10 });
		expect(history.items.map((l) => l.id)).toEqual([String(lottery._id)]);
		expect(history.items[0]?.items).toHaveLength(2);
		expect(history.nextCursor).toBeNull();
	});

	test("draw without tickets rolls items and pot into the next lottery", async () => {
		const host = await makeUser();
		const items = await makeStakeItems(host, [900]);
		const lottery = await ensureOpenLottery();
		await contributeItems(host, {
			itemIds: items,
			lotteryId: String(lottery._id),
		});
		await forceDue(lottery._id);
		await drawDueLotteries();
		const next = await LotteryModel.findOne({ status: "open" }).lean();
		expect(next?.pot).toBe(900);
		expect(
			await LotteryItemModel.countDocuments({ lotteryId: next?._id })
		).toBe(1);
		expect(await heldRowsOf(lottery._id)).toHaveLength(0);
		expect(await heldRowsOf(next?._id as mongoose.Types.ObjectId)).toHaveLength(
			1
		);
		expect(await inventoryOf(host.userId)).toHaveLength(0);
	});

	test("after a legacy import new lotteries number past the imported ones and the draw works", async () => {
		await LotteryModel.create({
			clientSeed: "c",
			drawAt: new Date(Date.now() - 86_400_000),
			legacyId: 500,
			number: 500,
			serverSeed: "s",
			serverSeedHash: "h".repeat(64),
			startedAt: new Date(Date.now() - 2 * 86_400_000),
			status: "drawn",
		});
		const open = await ensureOpenLottery();
		expect(open.number).toBe(501);
		const player = await makeUser({ luckycoins: 1 });
		await buyTickets(player, {
			amount: 1,
			lotteryId: String(open._id),
			start: 1,
		});
		await forceDue(open._id);
		const result = await drawDueLotteries();
		expect(result.drawn[0]?.nextNumber).toBe(502);
		expect(
			(await LotteryModel.findById(open._id).lean())?.winnerId?.toString()
		).toBe(player.id);
	});

	test("lucky-coin reset races with purchases in the new lottery but never skips a user", async () => {
		const users = await Promise.all(
			Array.from({ length: 12 }, () => makeUser({ luckycoins: 50 }))
		);
		const lottery = await ensureOpenLottery();
		const drawnId = new mongoose.Types.ObjectId();
		const [reset] = await Promise.all([
			resetLuckyCoins(drawnId),
			...users.map((u, i) =>
				codeOf(
					buyTickets(u, {
						amount: 5,
						lotteryId: String(lottery._id),
						start: 1 + i * 5,
					})
				)
			),
		]);
		expect(reset.failed).toBe(0);
		for (const u of users) {
			// biome-ignore lint/performance/noAwaitInLoops: test assertions
			expect((await profileOf(u.id))?.luckycoins).toBe(0);
		}
		// Ledger stays consistent: every coin movement is recorded.
		const rows = await LedgerEntryModel.find({ currency: "luckycoins" }).lean();
		for (const u of users) {
			const sum = rows
				.filter((r) => String(r.userId) === u.id)
				.reduce((acc, r) => acc + r.delta, 0);
			expect(sum).toBe(-50);
		}
	});

	test("the reset takes the coins that wait in a coinflip and the jackpot too", async () => {
		const host = await makeUser({ luckycoins: 100 });
		const player = await makeUser({ luckycoins: 100 });
		await createCoinflip(host, 1, 60);
		const { round } = await ensureCurrentRound();
		await depositToJackpot(player, round, 100);
		const reset = await resetLuckyCoins(new mongoose.Types.ObjectId());
		expect(reset.failed).toBe(0);
		expect((await profileOf(host.id))?.luckycoins).toBe(0);
		expect((await profileOf(player.id))?.luckycoins).toBe(0);
		expect(await CoinflipModel.countDocuments({ ended: false })).toBe(0);
		expect((await JackpotModel.findOne({ round }).lean())?.coins).toBe(0);
	});

	/** A drawn lottery whose lucky coins still have to be reset. */
	const drawnLottery = async (startedAt?: Date) => {
		const { _id } = await ensureOpenLottery();
		await LotteryModel.updateOne(
			{ _id },
			{
				$set: {
					status: "drawn",
					...(startedAt && { luckyCoinsResetStartedAt: startedAt }),
				},
			}
		);
		return _id;
	};
	const earn = (user: { userId: mongoose.Types.ObjectId }, coins: number) =>
		credit(user.userId, "luckycoins", coins, { reason: "test.earned" });
	const coinsOf = async (user: { id: string }) =>
		(await profileOf(user.id))?.luckycoins;

	test("a reset that was cut off leaves the coins earned since it began", async () => {
		const emptied = await makeUser();
		const waiting = await makeUser({ luckycoins: 50 });
		const host = await makeUser({ luckycoins: 40 });
		await drawnLottery(new Date(Date.now() - 60_000));
		await earn(emptied, 10);
		await earn(waiting, 5);
		// Old coins in a game, and new coins in a game: both come back first.
		await createCoinflip(host, 1, 40);
		await createCoinflip(emptied, 1, 10);

		const first = await drawDueLotteries();
		expect(first.resetFailures).toBe(0);
		expect(await coinsOf(emptied)).toBe(10);
		expect(await coinsOf(waiting)).toBe(5);
		expect(await coinsOf(host)).toBe(0);

		const second = await drawDueLotteries();
		expect(second.resetProfiles).toBe(0);
		expect(await coinsOf(emptied)).toBe(10);
	});

	test("a game that cannot be ended stops neither the other games nor the reset (#4030)", async () => {
		const host = await makeUser({ luckycoins: 100 });
		const player = await makeUser({ luckycoins: 100 });
		await createCoinflip(host, 1, 60);
		const { round } = await ensureCurrentRound();
		await depositToJackpot(player, round, 100);
		const lotteryId = await drawnLottery();
		// Only the flip tells its host this way.
		const notice = spyOn(NotificationModel, "create").mockImplementation((() =>
			Promise.reject(new Error("no notice"))) as never);
		try {
			expect((await drawDueLotteries()).resetFailures).toBe(1);
		} finally {
			notice.mockRestore();
		}
		expect(await coinsOf(host)).toBe(0);
		expect(await coinsOf(player)).toBe(0);
		expect((await JackpotModel.findOne({ round }).lean())?.coins).toBe(0);

		// The next run ends no games that were started since.
		await earn(player, 20);
		await createCoinflip(player, 1, 5);
		expect((await drawDueLotteries()).resetFailures).toBe(0);
		expect(await CoinflipModel.countDocuments({ ended: false })).toBe(2);
		expect(await coinsOf(player)).toBe(15);
		expect(
			(await LotteryModel.findById(lotteryId).lean())?.luckyCoinsResetAt
		).toBeTruthy();
	});

	test("a wallet that fails is tried again alone: no new coins taken, no games ended", async () => {
		const player = await makeUser({ luckycoins: 30 });
		const broken = await makeUser({ luckycoins: 1 });
		// Half a coin cannot be booked, so this wallet fails.
		const setBroken = (luckycoins: number) =>
			ProfileModel.collection.updateOne(
				{ userId: broken.userId },
				{ $set: { luckycoins } }
			);
		await setBroken(1.5);
		const lotteryId = await drawnLottery();
		const { events, result: first } = await warnedBy(
			"casino.lucky_coin_reset_failed",
			() => drawDueLotteries()
		);
		expect(first.resetFailures).toBe(1);
		// The reason is in the log.
		expect(events).toMatchObject([{ error: { message: expect.any(String) } }]);
		expect(await coinsOf(player)).toBe(0);

		await earn(player, 20);
		await createCoinflip(player, 1, 5);
		const second = await drawDueLotteries();
		expect(second).toMatchObject({ resetFailures: 1, resetProfiles: 0 });
		expect(await coinsOf(player)).toBe(15);
		expect(await CoinflipModel.countDocuments({ ended: false })).toBe(1);

		// The job tells staff.
		const told = await warnedBy("job.alert", () =>
			runJob(drawLotteryJob, "manual")
		);
		expect(told.result).toMatchObject({ result: { failed: 1 }, status: "ok" });
		expect(told.events).toMatchObject([
			{ data: { failed: 1 }, job: "draw-lottery", kind: "part-failed" },
		]);

		await setBroken(3);
		const third = await drawDueLotteries();
		expect(third).toMatchObject({ resetFailures: 0, resetProfiles: 1 });
		expect(await coinsOf(broken)).toBe(0);
		expect(await coinsOf(player)).toBe(15);
		expect(
			(await LotteryModel.findById(lotteryId).lean())?.luckyCoinsResetAt
		).toBeTruthy();
	});
});
