// The coins of Plinko and Slide and the start of every round of Mines, Plinko
// and Slide (#6313): a round is bet on once, paid as its result says, and its
// result can be worked out again. The rest of Mines is in solo-mines.test.ts.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { PLINKO_PAYS } from "@hype/contracts/plinko-rules";
import { SOLO_GAMES, soloPayout } from "@hype/contracts/solo-rules";
import {
	CasinoSoloRoundModel,
	LedgerEntryModel,
	TradeBanModel,
} from "@hype/db";

import { returnHeldCoins } from "../coinflip/return-held-coins";
import { type ArmedFailpoint, failOnCall } from "../market/testing/failpoint";
import { ensureReadyRound, placeSoloBet } from "./solo";
import {
	getOwnSoloRounds,
	getSoloHistory,
	getSoloView,
	verifySoloRound,
} from "./solo-views";
import {
	clearCollections,
	codeOf,
	makeUser,
	profileOf,
	setupTestDb,
	type TestUser,
} from "./test-helpers";

let armed: ArmedFailpoint | null = null;
setupTestDb("solo");
beforeEach(async () => {
	await clearCollections();
	await TradeBanModel.deleteMany({});
});
afterEach(() => {
	armed?.restore();
	armed = null;
});

const coinsOf = async (user: TestUser) =>
	(await profileOf(user.id))?.luckycoins;

async function plinko(user: TestUser, coins = 10): Promise<number> {
	const { number } = await ensureReadyRound("plinko", user.userId);
	await placeSoloBet("plinko", user.id, {
		coins,
		risk: "low",
		round: number,
		table: "scrap",
	});
	return number;
}

async function slide(user: TestUser, target: number): Promise<number> {
	const { number } = await ensureReadyRound("slide", user.userId);
	await placeSoloBet("slide", user.id, {
		coins: 10,
		round: number,
		table: "scrap",
		target,
	});
	return number;
}

/** What the wallet history says the rounds of a player came to. */
const PLINKO_REASONS = /^casino\.plinko\./;
const SLIDE_REASONS = /^casino\.slide\./;
const ledgerSum = async (user: TestUser, reason: RegExp) =>
	(await LedgerEntryModel.find({ reason, userId: user.userId }).lean()).reduce(
		(sum, { delta }) => sum + delta,
		0
	);

describe("the round that is ready", () => {
	test("is one for each player and game, also for many tabs at once", async () => {
		const user = await makeUser();
		const other = await makeUser();
		const made = await Promise.all(
			[1, 2, 3, 4].map(() => ensureReadyRound("slide", user.userId))
		);
		expect(new Set(made.map(({ number }) => number)).size).toBe(1);
		await ensureReadyRound("mines", user.userId);
		const others = await ensureReadyRound("slide", other.userId);
		expect(others.number).not.toBe(made[0]?.number);
		expect(await CasinoSoloRoundModel.countDocuments()).toBe(3);
	});

	test("shows its hash and none of its secrets", async () => {
		const user = await makeUser();
		for (const game of SOLO_GAMES) {
			// biome-ignore lint/performance/noAwaitInLoops: one game after the other
			const view = await getSoloView(game, user.id);
			expect(Object.keys(view.next ?? {}).sort()).toEqual([
				"hash",
				"number",
				"publicSeed",
			]);
			expect(await verifySoloRound(game, view.next?.number ?? 0)).toBeNull();
			expect((await getSoloHistory(game, undefined, 10)).items).toEqual([]);
			expect(await getSoloView(game, null)).toEqual({
				last: [],
				next: null,
				open: null,
			});
		}
	});

	test("holds no coins, so the weekly reset leaves it alone", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { number } = await ensureReadyRound("mines", user.userId);
		expect(await returnHeldCoins()).toBe(0);
		expect((await ensureReadyRound("mines", user.userId)).number).toBe(number);
	});
});

describe("a bet", () => {
	test("on the same round at the same time is taken once", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { number: round } = await ensureReadyRound("plinko", user.userId);
		const bet = () =>
			codeOf(
				placeSoloBet("plinko", user.id, {
					coins: 10,
					risk: "high",
					round,
					table: "scrap",
				})
			);
		const codes = await Promise.all([bet(), bet(), bet()]);
		expect(codes.sort()).toEqual(["CLOSED", "CLOSED", "OK"]);
		expect(
			await LedgerEntryModel.countDocuments({ reason: "casino.plinko.stake" })
		).toBe(1);
		expect(await CasinoSoloRoundModel.countDocuments({ status: "ready" })).toBe(
			1
		);
	});

	test("on an old round, or on the round of another player, is refused", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const other = await makeUser({ luckycoins: 100 });
		const old = await plinko(user);
		const coins = await coinsOf(user);
		const bet = (who: TestUser, round: number) =>
			codeOf(
				placeSoloBet("plinko", who.id, {
					coins: 10,
					risk: "low",
					round,
					table: "scrap",
				})
			);
		const { number } = await ensureReadyRound("plinko", user.userId);
		expect(await bet(user, old)).toBe("CLOSED");
		expect(await bet(other, number)).toBe("CLOSED");
		expect(await coinsOf(user)).toBe(coins);
		expect(await coinsOf(other)).toBe(100);
	});

	test("without the coins changes nothing", async () => {
		const user = await makeUser({ luckycoins: 9 });
		const { number } = await ensureReadyRound("plinko", user.userId);
		expect(await codeOf(plinko(user))).toBe("INSUFFICIENT");
		expect(await coinsOf(user)).toBe(9);
		expect((await ensureReadyRound("plinko", user.userId)).number).toBe(number);
	});

	test("outside the limits of the table is refused", async () => {
		const user = await makeUser({ luckycoins: 1000 });
		for (const coins of [5, 15, 60]) {
			// biome-ignore lint/performance/noAwaitInLoops: one refusal at a time
			expect(await codeOf(plinko(user, coins))).toBe("BET_LIMIT");
		}
		expect(await coinsOf(user)).toBe(1000);
	});

	test("of a player with a trade ban is refused", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await TradeBanModel.create({
			createdAt: new Date(),
			expiresAt: null,
			issuedById: user.userId,
			reason: "Scamming",
			steamId: user.steamId,
			userId: user.userId,
		});
		expect(await codeOf(slide(user, 200))).toBe("TRADE_BANNED");
		expect(await coinsOf(user)).toBe(100);
	});

	test("that cannot be written to the end is not taken at all", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { number } = await ensureReadyRound("slide", user.userId);
		armed = failOnCall(LedgerEntryModel, "insertMany");
		expect(await codeOf(slide(user, 200))).toContain("failpoint");
		armed.restore();
		expect(await coinsOf(user)).toBe(100);
		expect((await ensureReadyRound("slide", user.userId)).number).toBe(number);
		expect(await codeOf(slide(user, 200))).toBe("OK");
	});
});

describe("the end", () => {
	test("Plinko pays the slot, and the wallet history agrees", async () => {
		const user = await makeUser({ luckycoins: 1000 });
		for (let i = 0; i < 6; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one round after the other
			await plinko(user, 50);
		}
		const { last, next, open } = await getSoloView("plinko", user.id);
		expect(open).toBeNull();
		expect(last).toHaveLength(6);
		expect(last.map(({ number }) => number)).not.toContain(next?.number);
		for (const round of last) {
			expect(round.path).toHaveLength(12);
			expect(round.multiplier).toBe(PLINKO_PAYS.low[round.slot] ?? -1);
			expect(round.payout).toBe(soloPayout(50, round.multiplier));
		}
		const change = last.reduce((sum, { payout }) => sum + payout - 50, 0);
		expect(await coinsOf(user)).toBe(1000 + change);
		expect(await ledgerSum(user, PLINKO_REASONS)).toBe(change);
	});

	test("Slide pays the target when the reel got that far, else nothing", async () => {
		const user = await makeUser({ luckycoins: 1000 });
		for (const target of [101, 200, 10_000, 101, 200]) {
			// biome-ignore lint/performance/noAwaitInLoops: one round after the other
			await slide(user, target);
		}
		const { last } = await getSoloView("slide", user.id);
		expect(last).toHaveLength(5);
		for (const { payout, result, target } of last) {
			expect(payout).toBe(result >= target ? soloPayout(10, target) : 0);
		}
		const change = last.reduce((sum, { payout }) => sum + payout - 10, 0);
		expect(await coinsOf(user)).toBe(1000 + change);
		expect(await ledgerSum(user, SLIDE_REASONS)).toBe(change);
	});

	test("the seeds give the result and the hash again", async () => {
		const user = await makeUser({ luckycoins: 1000 });
		const [ball, reel] = [await plinko(user), await slide(user, 200)];
		const [first, second] = await Promise.all([
			verifySoloRound("plinko", ball),
			verifySoloRound("slide", reel),
		]);
		for (const check of [first, second]) {
			expect(check?.matches).toBe(true);
			expect(check?.computedHash).toBe(check?.hash ?? "");
		}
		const { items } = await getSoloHistory("slide", undefined, 10);
		expect(items[0]?.result).toBe(Number(second?.result));
	});

	test("history has the rounds of everybody, own rounds only the player's", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const other = await makeUser({ luckycoins: 100 });
		const mine = await slide(user, 200);
		const theirs = await slide(other, 200);
		const numbers = ({ items }: { items: { number: number }[] }) =>
			items.map(({ number }) => number).sort((a, b) => a - b);
		expect(numbers(await getSoloHistory("slide", undefined, 10))).toEqual([
			mine,
			theirs,
		]);
		expect(
			numbers(await getOwnSoloRounds("slide", user.id, undefined, 10))
		).toEqual([mine]);
		const page = await getSoloHistory("slide", undefined, 1);
		expect(numbers(page)).toEqual([theirs]);
		expect(
			numbers(await getSoloHistory("slide", page.nextCursor ?? "", 1))
		).toEqual([mine]);
	});
});
