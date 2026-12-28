// Getting bingo cards (#220): the first is free, the others take their coins
// once, and a draw that is over in any other way gives them back. The cards
// come out of the seed.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import {
	BINGO_CARD_COINS,
	BINGO_COLUMN_RANGE,
	BINGO_FREE_CELL,
	BINGO_MAX_CARDS,
	BINGO_MAX_PLAYERS,
	BINGO_NUMBERS,
	nextBingoStart,
} from "@hype/contracts/bingo-rules";
import {
	CasinoTableRoundModel,
	CasinoTableSeatModel,
	DelayedJobModel,
	LedgerEntryModel,
	NotificationModel,
} from "@hype/db";

import { returnHeldCoins } from "../coinflip/return-held-coins";
import { type ArmedFailpoint, failOnCall } from "../market/testing/failpoint";
import { buyBingoCards, ensureBingoRound } from "./bingo";
import { bingoCells, newBingoOrder } from "./bingo-fair";
import { getBingo, getOwnBingo } from "./bingo-views";
import {
	clearCollections,
	codeOf,
	makeUser,
	profileOf,
	setupTestDb,
	type TestUser,
} from "./test-helpers";

let armed: ArmedFailpoint | null = null;

setupTestDb("bingo");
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

/** Cards in the open draw. */
async function buy(user: TestUser, cards: number) {
	const { number } = await ensureBingoRound();
	await buyBingoCards(user.id, { cards, round: number });
	return number;
}

describe("getting cards", () => {
	test("the first card is free and books nothing", async () => {
		const user = await makeUser({ luckycoins: 0 });
		const number = await buy(user, 1);
		expect(await coinsOf(user)).toBe(0);
		expect(await ledgerOf(user)).toEqual([]);
		const { mine, round } = await getBingo(user.id);
		expect(round.number).toBe(number);
		expect(round.phase).toBe("sale");
		expect(round.players).toBe(1);
		expect(round.pot.total).toBe(0);
		expect(mine?.cards.map((card) => card.number)).toEqual([1]);
	});

	test("more cards cost coins, which are the pot", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await buy(user, 3);
		await buy(user, 2);
		expect(await coinsOf(user)).toBe(100 - 4 * BINGO_CARD_COINS);
		expect(await ledgerOf(user)).toEqual([
			["casino.bingo.stake", -2 * BINGO_CARD_COINS],
			["casino.bingo.stake", -2 * BINGO_CARD_COINS],
		]);
		const round = await ensureBingoRound();
		expect(round.coins).toBe(4 * BINGO_CARD_COINS);
		expect(round.seatCount).toBe(1);
		expect(round.drawn).toBe(5);
		expect(await CasinoTableSeatModel.countDocuments()).toBe(1);
	});

	test("five cards is the most, and one too many takes nothing", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await buy(user, BINGO_MAX_CARDS - 1);
		const before = await coinsOf(user);
		expect(await codeOf(buy(user, 2))).toBe("CARD_LIMIT");
		expect(await coinsOf(user)).toBe(before);
		expect(await codeOf(buy(user, 1))).toBe("OK");
		expect(await codeOf(buy(user, 1))).toBe("CARD_LIMIT");
	});

	test("orders at the same moment give one free card, and no number twice", async () => {
		const a = await makeUser({ luckycoins: 100 });
		const b = await makeUser({ luckycoins: 100 });
		await ensureBingoRound();
		await Promise.all([buy(a, 1), buy(a, 1), buy(b, 2)]);
		expect(await coinsOf(a)).toBe(100 - BINGO_CARD_COINS);
		expect(await coinsOf(b)).toBe(100 - BINGO_CARD_COINS);
		const seats = await CasinoTableSeatModel.find().lean();
		const numbers = seats.flatMap((seat) =>
			(seat.bingo ?? []).map((card) => card.number)
		);
		expect(numbers.sort((x, y) => x - y)).toEqual([1, 2, 3, 4]);
		expect((await ensureBingoRound()).seatCount).toBe(2);
	});

	test("an order from a page that is behind takes nothing (#4600)", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { number } = await ensureBingoRound();
		const free = { cards: 1, held: 0, round: number };
		expect(await codeOf(buyBingoCards(user.id, free))).toBe("OK");
		// A second tab still shows the free card.
		expect(await codeOf(buyBingoCards(user.id, free))).toBe("CARDS_CHANGED");
		expect(await coinsOf(user)).toBe(100);
		expect((await getBingo(user.id)).mine?.cards).toHaveLength(1);
		expect(await codeOf(buyBingoCards(user.id, { ...free, held: 1 }))).toBe(
			"OK"
		);
		expect(await coinsOf(user)).toBe(100 - BINGO_CARD_COINS);
	});

	test("two tabs at the same moment get the free card once and pay nothing", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { number } = await ensureBingoRound();
		const free = { cards: 1, held: 0, round: number };
		const codes = await Promise.all([
			codeOf(buyBingoCards(user.id, free)),
			codeOf(buyBingoCards(user.id, free)),
		]);
		expect(codes.sort()).toEqual(["CARDS_CHANGED", "OK"]);
		expect(await coinsOf(user)).toBe(100);
		expect((await getBingo(user.id)).mine?.cards).toHaveLength(1);
	});

	test("a short balance changes nothing", async () => {
		const user = await makeUser({ luckycoins: BINGO_CARD_COINS - 1 });
		expect(await codeOf(buy(user, 2))).toBe("INSUFFICIENT");
		expect(await coinsOf(user)).toBe(BINGO_CARD_COINS - 1);
		const round = await ensureBingoRound();
		expect([round.coins, round.drawn, round.seatCount]).toEqual([0, 0, 0]);
		expect(await CasinoTableSeatModel.countDocuments()).toBe(0);
	});

	test("a draw that has started, or is not the one shown, sells no card", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { number, startsAt } = await ensureBingoRound();
		const order = { cards: 2, round: number };
		expect(
			await codeOf(buyBingoCards(user.id, { ...order, round: number + 1 }))
		).toBe("CLOSED");
		// The clock decides, also when no job has started the draw yet.
		expect(await codeOf(buyBingoCards(user.id, order, startsAt))).toBe(
			"CLOSED"
		);
		expect(await coinsOf(user)).toBe(100);
		const last = new Date(startsAt.getTime() - 1);
		expect(await codeOf(buyBingoCards(user.id, order, last))).toBe("OK");
	});

	test("a full draw takes nobody new, and a player in it can add", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const late = await makeUser({ luckycoins: 100 });
		await buy(user, 1);
		await CasinoTableRoundModel.updateOne(
			{ game: "bingo", status: "open" },
			{ $set: { seatCount: BINGO_MAX_PLAYERS } }
		);
		expect(await codeOf(buy(late, 1))).toBe("TABLE_FULL");
		expect(await codeOf(buy(user, 1))).toBe("OK");
	});

	test("stopped halfway, an order leaves no trace and can be made again", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await ensureBingoRound();
		armed = failOnCall(CasinoTableSeatModel, "create");
		await expect(buy(user, 3)).rejects.toThrow("failpoint");
		armed.restore();
		expect(await coinsOf(user)).toBe(100);
		expect(await ledgerOf(user)).toEqual([]);
		expect((await ensureBingoRound()).drawn).toBe(0);
		await buy(user, 3);
		expect(await coinsOf(user)).toBe(100 - 2 * BINGO_CARD_COINS);
	});

	test("visitors at the same moment open one draw", async () => {
		const now = new Date();
		const rounds = await Promise.all(
			[1, 2, 3, 4].map(() => ensureBingoRound(now))
		);
		expect(new Set(rounds.map(({ number }) => number)).size).toBe(1);
		expect(rounds[0]?.startsAt).toEqual(nextBingoStart(now));
	});
});

describe("given back", () => {
	test("the weekly reset returns paid cards once and opens a new draw", async () => {
		const paid = await makeUser({ luckycoins: 100 });
		const free = await makeUser({ luckycoins: 100 });
		const number = await buy(paid, 3);
		await buy(free, 1);
		await Promise.all([returnHeldCoins(), returnHeldCoins()]);
		await returnHeldCoins();
		expect(await coinsOf(paid)).toBe(100);
		expect(await coinsOf(free)).toBe(100);
		expect(await ledgerOf(paid)).toEqual([
			["casino.bingo.stake", -2 * BINGO_CARD_COINS],
			["casino.bingo.returned", 2 * BINGO_CARD_COINS],
		]);
		expect(await ledgerOf(free)).toEqual([]);
		expect(
			await NotificationModel.countDocuments({ recipientId: paid.userId })
		).toBe(1);
		const own = await getOwnBingo(paid.id, undefined, 10);
		expect(own.items[0]?.status).toBe("refunded");
		expect((await ensureBingoRound()).number).toBeGreaterThan(number);
	});
});

describe("the cards", () => {
	const SEED = "9f5a2ca4ca5fc30d1735b09914f90eea";

	test("each has five different numbers of the right range in a column", () => {
		for (let card = 1; card <= 200; card += 1) {
			const cells = bingoCells(SEED, 7, card);
			expect(cells).toHaveLength(25);
			expect(cells[BINGO_FREE_CELL]).toBe(0);
			expect(new Set(cells).size).toBe(25);
			const right = cells.every((number, cell) => {
				const from = (cell % 5) * BINGO_COLUMN_RANGE;
				return number === 0 || (number > from && number <= from + 15);
			});
			expect(right).toBe(true);
		}
	});

	test("the same seed deals the same card, another number another one", () => {
		expect(bingoCells(SEED, 7, 1)).toEqual(bingoCells(SEED, 7, 1));
		expect(bingoCells(SEED, 7, 1)).not.toEqual(bingoCells(SEED, 7, 2));
		expect(bingoCells(SEED, 7, 1)).not.toEqual(bingoCells(SEED, 8, 1));
	});

	test("an order has every number once", () => {
		const order = newBingoOrder();
		expect([...order].sort((a, b) => a - b)).toEqual(
			Array.from({ length: BINGO_NUMBERS }, (_, i) => i + 1)
		);
	});
});
