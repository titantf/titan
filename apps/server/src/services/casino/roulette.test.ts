// The money of roulette (#848): a bet takes the coins once, the spin pays each
// winner once, whatever runs twice or stops in the middle, and a round that is
// not spun gives everything back.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import {
	ROULETTE_LIMITS,
	ROULETTE_MAX_PLAYERS,
	type RouletteStake,
	roulettePayout,
} from "@hype/contracts/roulette-rules";
import {
	CasinoTableRoundModel,
	CasinoTableSeatModel,
	DelayedJobModel,
	LedgerEntryModel,
	NotificationModel,
} from "@hype/db";

import { spinRouletteJob } from "../../jobs/roulette-spin";
import { fireTogether } from "../../jobs/test-helpers";
import { returnHeldCoins } from "../coinflip/return-held-coins";
import { type ArmedFailpoint, failOnCall } from "../market/testing/failpoint";
import { clearCache } from "../stats/cache";
import { ensureOpenRound, placeBets, settleDueRounds } from "./roulette";
import { getOwnRounds, getTable, verifyRound } from "./roulette-views";
import {
	clearCollections,
	codeOf,
	makeUser,
	profileOf,
	setupTestDb,
	type TestUser,
} from "./test-helpers";

let armed: ArmedFailpoint | null = null;

setupTestDb("roulette");
beforeEach(async () => {
	await clearCollections();
	await DelayedJobModel.deleteMany({});
});
afterEach(() => {
	armed?.restore();
	armed = null;
});

const coinsOf = async (user: TestUser) =>
	(await profileOf(user.id))?.luckycoins;

/** Ledger rows of a player: reason and coins, oldest first. */
const ledgerOf = async (user: TestUser) =>
	(
		await LedgerEntryModel.find({ userId: user.userId }).sort({ _id: 1 }).lean()
	).map((row) => [row.reason, row.delta]);

/** Bet at the Scrap table, in its open round. */
async function betOn(user: TestUser, bets: RouletteStake[]) {
	const { number } = await ensureOpenRound("scrap");
	await placeBets(user.id, { bets, round: number, table: "scrap" });
	return number;
}

/** The pocket of the open round, set for the test. */
const fixPocket = (pocket: number) =>
	CasinoTableRoundModel.updateOne(
		{ status: "open", table: "scrap" },
		{ $set: { result: String(pocket) } }
	);

const afterBetting = () => new Date(Date.now() + 60_000);

/** The betting time of the open round is over now. */
const endBetting = () =>
	CasinoTableRoundModel.updateOne(
		{ status: "open", table: "scrap" },
		{ $set: { closesAt: new Date(Date.now() - 1000) } }
	);

describe("betting", () => {
	test("takes the coins once, books them and starts the clock", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const number = await betOn(user, [
			{ coins: 10, spot: "red" },
			{ coins: 5, spot: "straight-17" },
		]);
		expect(await coinsOf(user)).toBe(85);
		expect(await ledgerOf(user)).toEqual([["casino.roulette.stake", -15]]);
		const view = await getTable("scrap", user.id);
		expect(view.round.number).toBe(number);
		expect(view.round.coins).toBe(15);
		expect(view.round.spinAt).not.toBeNull();
		expect(view.mine?.coins).toBe(15);
		expect(view.mine?.pocket).toBeNull();
		expect(view.tables[0]).toEqual({ players: 1, table: "scrap" });
	});

	test("more bets join the same seat and leave the clock alone", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await betOn(user, [{ coins: 10, spot: "red" }]);
		const first = await ensureOpenRound("scrap");
		await betOn(user, [
			{ coins: 10, spot: "red" },
			{ coins: 1, spot: "low" },
		]);
		const round = await ensureOpenRound("scrap");
		expect(round.closesAt).toEqual(first.closesAt);
		expect(round.seatCount).toBe(1);
		expect(round.coins).toBe(21);
		const seats = await CasinoTableSeatModel.find().lean();
		expect(seats).toHaveLength(1);
		expect(seats[0]?.bets.map((b) => [b.spot, b.coins])).toEqual([
			["red", 20],
			["low", 1],
		]);
		expect(await coinsOf(user)).toBe(79);
	});

	test("two bets at the same moment both count, on one seat", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const other = await makeUser({ luckycoins: 100 });
		await ensureOpenRound("scrap");
		await Promise.all([
			betOn(user, [{ coins: 10, spot: "red" }]),
			betOn(user, [{ coins: 20, spot: "black" }]),
			betOn(other, [{ coins: 5, spot: "even" }]),
		]);
		expect(await coinsOf(user)).toBe(70);
		expect(await coinsOf(other)).toBe(95);
		const round = await ensureOpenRound("scrap");
		expect(round.seatCount).toBe(2);
		expect(round.coins).toBe(35);
		expect(await CasinoTableSeatModel.countDocuments()).toBe(2);
	});

	test("the limits hold over all bets of the round; nothing is taken", async () => {
		const { max, round } = ROULETTE_LIMITS.scrap;
		const user = await makeUser({ luckycoins: 2000 });
		const red = (coins: number) => betOn(user, [{ coins, spot: "red" }]);
		expect(await codeOf(red(max + 1))).toBe("BET_LIMIT");
		expect(await codeOf(red(max))).toBe("OK");
		expect(await codeOf(red(1))).toBe("BET_LIMIT");
		const rest = Array.from({ length: round / max - 1 }, (_, i) => ({
			coins: max,
			spot: `straight-${i}`,
		}));
		await betOn(user, rest);
		expect(await codeOf(betOn(user, [{ coins: 1, spot: "low" }]))).toBe(
			"BET_LIMIT"
		);
		expect(await coinsOf(user)).toBe(2000 - round);
		const { number } = await ensureOpenRound("reclaimed");
		const small = {
			bets: [{ coins: ROULETTE_LIMITS.reclaimed.min - 1, spot: "red" }],
			round: number,
			table: "reclaimed" as const,
		};
		expect(await codeOf(placeBets(user.id, small))).toBe("BET_LIMIT");
		expect(await coinsOf(user)).toBe(2000 - round);
	});

	test("a short balance changes nothing", async () => {
		const user = await makeUser({ luckycoins: 5 });
		expect(await codeOf(betOn(user, [{ coins: 6, spot: "red" }]))).toBe(
			"INSUFFICIENT"
		);
		expect(await coinsOf(user)).toBe(5);
		expect(await ledgerOf(user)).toEqual([]);
		expect((await ensureOpenRound("scrap")).closesAt).toBeUndefined();
	});

	test("a round that is over, or is not the one shown, takes no bet", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const number = await betOn(user, [{ coins: 10, spot: "red" }]);
		const late = {
			bets: [{ coins: 10, spot: "red" }],
			table: "scrap" as const,
		};
		expect(
			await codeOf(placeBets(user.id, { ...late, round: number + 1 }))
		).toBe("CLOSED");
		await endBetting();
		expect(await codeOf(placeBets(user.id, { ...late, round: number }))).toBe(
			"CLOSED"
		);
		expect(await coinsOf(user)).toBe(90);
	});

	test("a full round takes nobody new, and a player in it can add", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const late = await makeUser({ luckycoins: 100 });
		await betOn(user, [{ coins: 10, spot: "red" }]);
		await CasinoTableRoundModel.updateOne(
			{ status: "open", table: "scrap" },
			{ $set: { seatCount: ROULETTE_MAX_PLAYERS } }
		);
		expect(await codeOf(betOn(late, [{ coins: 10, spot: "red" }]))).toBe(
			"TABLE_FULL"
		);
		expect(await coinsOf(late)).toBe(100);
		expect(await codeOf(betOn(user, [{ coins: 10, spot: "red" }]))).toBe("OK");
	});

	test("stopped halfway, a bet leaves no trace and can be made again", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await ensureOpenRound("scrap");
		armed = failOnCall(CasinoTableSeatModel, "updateOne");
		await expect(betOn(user, [{ coins: 10, spot: "red" }])).rejects.toThrow(
			"failpoint"
		);
		armed.restore();
		expect(await coinsOf(user)).toBe(100);
		expect(await ledgerOf(user)).toEqual([]);
		await betOn(user, [{ coins: 10, spot: "red" }]);
		expect(await coinsOf(user)).toBe(90);
	});
});

describe("the spin", () => {
	test("pays every winning bet of a seat in one entry and opens the next round", async () => {
		const winner = await makeUser({ luckycoins: 100 });
		const loser = await makeUser({ luckycoins: 100 });
		const bets = [
			{ coins: 2, spot: "straight-17" },
			{ coins: 3, spot: "split-17-20" },
			{ coins: 4, spot: "street-16" },
			{ coins: 5, spot: "corner-16" },
			{ coins: 6, spot: "line-16" },
			{ coins: 7, spot: "dozen-2" },
			{ coins: 8, spot: "column-2" },
			{ coins: 9, spot: "black" },
			{ coins: 10, spot: "red" },
		];
		const number = await betOn(winner, bets);
		await betOn(loser, [{ coins: 50, spot: "red" }]);
		await fixPocket(17);
		expect(await settleDueRounds(afterBetting())).toEqual({
			failed: [],
			settled: 1,
		});
		const paid = 72 + 54 + 48 + 45 + 36 + 21 + 24 + 18;
		expect(
			bets.reduce((s, b) => s + roulettePayout(b.spot, b.coins, 17), 0)
		).toBe(paid);
		expect(await coinsOf(winner)).toBe(100 - 54 + paid);
		expect(await coinsOf(loser)).toBe(50);
		expect(await ledgerOf(winner)).toEqual([
			["casino.roulette.stake", -54],
			["casino.roulette.won", paid],
		]);
		const view = await getTable("scrap", winner.id);
		expect(view.round.number).toBeGreaterThan(number);
		expect(view.round.spinAt).toBeNull();
		expect(view.last[0]).toEqual({ number, pocket: 17 });
		expect(view.mine).toBeNull();
		expect(view.mineLast?.payout).toBe(paid);
		const own = await getOwnRounds(loser.id, undefined, 10);
		expect(own.items[0]?.payout).toBe(0);
		expect(own.items[0]?.pocket).toBe(17);
	});

	test("nothing is spun before the betting time is over", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await betOn(user, [{ coins: 10, spot: "red" }]);
		expect((await settleDueRounds(new Date())).settled).toBe(0);
		expect(await CasinoTableRoundModel.countDocuments()).toBe(1);
	});

	test("spins at the same moment pay once", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await betOn(user, [{ coins: 10, spot: "red" }]);
		await fixPocket(1);
		const later = afterBetting();
		const runs = await Promise.all(
			[1, 2, 3, 4].map(() => settleDueRounds(later))
		);
		expect(runs.reduce((sum, run) => sum + run.settled, 0)).toBe(1);
		expect(await coinsOf(user)).toBe(110);
		expect(await CasinoTableRoundModel.countDocuments({ status: "open" })).toBe(
			1
		);
	});

	test("the queue, the backstop and a run without a lock pay once", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await betOn(user, [{ coins: 10, spot: "red" }]);
		await fixPocket(1);
		await endBetting();
		await fireTogether(spinRouletteJob);
		expect(await coinsOf(user)).toBe(110);
	});

	test("stopped in the middle of paying, nobody is paid; the next run pays all once", async () => {
		const a = await makeUser({ luckycoins: 100 });
		const b = await makeUser({ luckycoins: 100 });
		await betOn(a, [{ coins: 10, spot: "red" }]);
		await betOn(b, [{ coins: 20, spot: "red" }]);
		await fixPocket(1);
		// The first winner is paid, the entry of the second one fails.
		armed = failOnCall(LedgerEntryModel, "insertMany", 2);
		const later = afterBetting();
		expect((await settleDueRounds(later)).failed).toHaveLength(1);
		armed.restore();
		expect(await coinsOf(a)).toBe(90);
		expect(await coinsOf(b)).toBe(80);
		expect(await CasinoTableSeatModel.countDocuments({ status: "open" })).toBe(
			2
		);

		expect((await settleDueRounds(later)).settled).toBe(1);
		expect((await settleDueRounds(later)).settled).toBe(0);
		expect(await coinsOf(a)).toBe(110);
		expect(await coinsOf(b)).toBe(120);
	});

	test("with no job running, the next visitor's read spins a due round", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const number = await betOn(user, [{ coins: 10, spot: "red" }]);
		await fixPocket(1);
		await endBetting();
		clearCache();
		const view = await getTable("scrap", null);
		expect(view.last[0]).toEqual({ number, pocket: 1 });
		expect(await coinsOf(user)).toBe(110);
	});
});

describe("given back", () => {
	test("the weekly reset returns every bet once and says so", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await betOn(user, [
			{ coins: 10, spot: "red" },
			{ coins: 5, spot: "low" },
		]);
		await Promise.all([returnHeldCoins(), returnHeldCoins()]);
		await returnHeldCoins();
		expect(await coinsOf(user)).toBe(100);
		expect(await ledgerOf(user)).toEqual([
			["casino.roulette.stake", -15],
			["casino.roulette.returned", 15],
		]);
		expect((await settleDueRounds(afterBetting())).settled).toBe(0);
		expect(await coinsOf(user)).toBe(100);
		expect(
			await NotificationModel.countDocuments({ recipientId: user.userId })
		).toBe(1);
		const own = await getOwnRounds(user.id, undefined, 10);
		expect(own.items[0]?.status).toBe("refunded");
		expect(own.items[0]?.pocket).toBeNull();
	});

	test("a round that cannot be returned does not stop the next one (#4030)", async () => {
		const users = [
			await makeUser({ luckycoins: 100 }),
			await makeUser({ luckycoins: 100 }),
		];
		for (const [i, table] of (["scrap", "reclaimed"] as const).entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: one bet after the other
			const { number } = await ensureOpenRound(table);
			await placeBets(users[i]?.id as string, {
				bets: [{ coins: 10, spot: "red" }],
				round: number,
				table,
			});
		}
		const all = () => Promise.all(users.map(coinsOf));
		expect(await all()).toEqual([90, 90]);
		armed = failOnCall(LedgerEntryModel, "insertMany");
		await expect(returnHeldCoins()).rejects.toThrow(
			"1 games with Lucky Coins could not be ended"
		);
		armed.restore();
		expect((await all()).sort()).toEqual([100, 90]);
		expect(await returnHeldCoins()).toBe(1);
		expect(await all()).toEqual([100, 100]);
		expect(await returnHeldCoins()).toBe(0);
	});
});

describe("fairness", () => {
	test("the hash is known before the bets and comes out of the seeds after", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const before = await getTable("scrap", null);
		expect(before.round.spinAt).toBeNull();
		await betOn(user, [{ coins: 10, spot: "red" }]);
		expect(await verifyRound(before.round.hash)).toBeNull();
		await settleDueRounds(afterBetting());
		const proof = await verifyRound(before.round.hash);
		expect(proof?.matches).toBe(true);
		expect(proof?.computedHash).toBe(before.round.hash);
		const after = await getTable("scrap", null);
		expect(proof?.pocket).toBe(after.last[0]?.pocket as number);
	});
});
