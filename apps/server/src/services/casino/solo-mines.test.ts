// A round of Mines after its bet (#6313): the mines stay hidden while it is
// open, and it ends once and pays once, whatever comes twice or together.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { MINES_TILES, minesMultiplier } from "@hype/contracts/mines-rules";
import { soloPayout } from "@hype/contracts/solo-rules";
import {
	CasinoSoloRoundModel,
	LedgerEntryModel,
	NotificationModel,
} from "@hype/db";

import { returnHeldCoins } from "../coinflip/return-held-coins";
import { getBlockers } from "../core/account-data/blockers";
import { type ArmedFailpoint, failOnCall } from "../market/testing/failpoint";
import { ensureReadyRound, placeSoloBet } from "./solo";
import { minesLayout } from "./solo-fair";
import { cashOutMines, revealMinesTile } from "./solo-mines";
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
setupTestDb("solo_mines");
beforeEach(clearCollections);
afterEach(() => {
	armed?.restore();
	armed = null;
});

/** What must not be in a view before the round ends. */
const SECRETS = /result|serverSeed|outcome/;

const coinsOf = async (user: TestUser) =>
	(await profileOf(user.id))?.luckycoins;

/** Bet 10 coins; the test looks where the mines are, a player cannot. */
async function start(user: TestUser, mines = 3) {
	const { number: round } = await ensureReadyRound("mines", user.userId);
	await placeSoloBet("mines", user.id, {
		coins: 10,
		mines,
		round,
		table: "scrap",
	});
	const row = await CasinoSoloRoundModel.findOne({
		game: "mines",
		number: round,
	})
		.select("+result")
		.orFail()
		.lean<{ result: string }>();
	const layout = minesLayout(row.result, mines);
	const gems = Array.from({ length: MINES_TILES }, (_, i) => i).filter(
		(tile) => !layout.includes(tile)
	);
	return { gems, layout, round };
}

const reveal = (user: TestUser, round: number, tile = 0) =>
	revealMinesTile(user.id, { round, tile });
const cashOut = (user: TestUser, round: number) =>
	cashOutMines(user.id, { round });

const paid = () =>
	LedgerEntryModel.countDocuments({ reason: "casino.mines.won" });

describe("an open round", () => {
	test("does not say where the mines are, and nobody can check it yet", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { gems, round } = await start(user);
		await reveal(user, round, gems[0]);
		const view = await getSoloView("mines", user.id);
		expect(view.open).toMatchObject({
			gems: [gems[0]],
			hit: null,
			layout: null,
			multiplier: minesMultiplier(3, 1),
			number: round,
			status: "open",
		});
		expect(view.next).toBeNull();
		expect(view.last).toEqual([]);
		expect(JSON.stringify(view)).not.toMatch(SECRETS);
		expect(await verifySoloRound("mines", round)).toBeNull();
		expect((await getSoloHistory("mines", undefined, 10)).items).toEqual([]);
		expect(await coinsOf(user)).toBe(90);
	});

	test("stands in the way of a second one, also from two tabs", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { number: round } = await ensureReadyRound("mines", user.userId);
		const bet = (wanted: number) =>
			codeOf(
				placeSoloBet("mines", user.id, {
					coins: 10,
					mines: 3,
					round: wanted,
					table: "scrap",
				})
			);
		const codes = await Promise.all([bet(round), bet(round)]);
		expect(codes.sort()).toEqual(["OK", "ROUND_OPEN"]);
		const { number } = await ensureReadyRound("mines", user.userId);
		expect(await bet(number)).toBe("ROUND_OPEN");
		expect(await coinsOf(user)).toBe(90);
	});

	test("stops the deletion of the account; one that is ready does not", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const blockers = () => getBlockers({ role: "user", userId: user.id });
		await ensureReadyRound("mines", user.userId);
		expect(await blockers()).toEqual([]);
		await start(user);
		expect(await blockers()).toEqual([{ code: "mines", count: 1 }]);
	});
});

describe("a tile", () => {
	test("that is open already changes nothing", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { gems, round } = await start(user);
		await reveal(user, round, gems[0]);
		await reveal(user, round, gems[0]);
		const { open } = await getSoloView("mines", user.id);
		expect(open?.gems).toEqual([gems[0] ?? -1]);
	});

	test("opened next to another one is not lost", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { gems, round } = await start(user);
		const two = gems.slice(0, 2);
		const codes = await Promise.all(
			two.map((tile) => codeOf(reveal(user, round, tile)))
		);
		expect(codes).toEqual(["OK", "OK"]);
		const { open } = await getSoloView("mines", user.id);
		expect([...(open?.gems ?? [])].sort((a, b) => a - b)).toEqual(two);
	});

	test("with a mine ends the round, shows every mine and pays nothing", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { gems, layout, round } = await start(user);
		await reveal(user, round, gems[0]);
		await reveal(user, round, layout[1]);
		const { last, next, open } = await getSoloView("mines", user.id);
		expect(open).toBeNull();
		expect(next?.number).not.toBe(round);
		expect(last[0]).toMatchObject({
			gems: [gems[0]],
			hit: layout[1],
			layout,
			multiplier: 0,
			payout: 0,
			status: "settled",
		});
		expect(await coinsOf(user)).toBe(90);
		// Nothing is opened or paid after the end.
		expect(await codeOf(reveal(user, round, gems[1]))).toBe("ROUND_NOT_FOUND");
		expect(await codeOf(cashOut(user, round))).toBe("ROUND_NOT_FOUND");
		expect(await coinsOf(user)).toBe(90);
	});

	test("of another player's round is not found", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const other = await makeUser({ luckycoins: 100 });
		const { gems, round } = await start(user);
		expect(await codeOf(reveal(other, round, gems[0]))).toBe("ROUND_NOT_FOUND");
		expect(await codeOf(cashOut(other, round))).toBe("ROUND_NOT_FOUND");
	});
});

describe("a cash-out", () => {
	test("pays the gems once, also when it is sent three times at once", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { gems, round } = await start(user);
		await reveal(user, round, gems[0]);
		await reveal(user, round, gems[1]);
		const codes = await Promise.all(
			[1, 2, 3].map(() => codeOf(cashOut(user, round)))
		);
		expect(codes.sort()).toEqual(["OK", "ROUND_NOT_FOUND", "ROUND_NOT_FOUND"]);
		const payout = soloPayout(10, minesMultiplier(3, 2));
		expect(await coinsOf(user)).toBe(90 + payout);
		expect(await paid()).toBe(1);
		const check = await verifySoloRound("mines", round);
		expect(check).toMatchObject({ matches: true, mines: 3 });
	});

	test("next to a mine ends the round one way only", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { gems, layout, round } = await start(user);
		await reveal(user, round, gems[0]);
		const codes = await Promise.all([
			codeOf(cashOut(user, round)),
			codeOf(reveal(user, round, layout[0])),
		]);
		expect(codes.sort()).toEqual(["OK", "ROUND_NOT_FOUND"]);
		const { last } = await getSoloView("mines", user.id);
		expect(last).toHaveLength(1);
		expect(await coinsOf(user)).toBe(90 + (last[0]?.payout ?? 0));
		expect(await paid()).toBe(last[0]?.hit === null ? 1 : 0);
	});

	test("before the first gem gives the bet back", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { round } = await start(user);
		await cashOut(user, round);
		expect(await coinsOf(user)).toBe(100);
	});

	test("comes by itself with the last gem", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { gems, round } = await start(user, 24);
		await reveal(user, round, gems[0]);
		const { last, open } = await getSoloView("mines", user.id);
		expect(open).toBeNull();
		const multiplier = minesMultiplier(24, 1);
		expect(last[0]).toMatchObject({
			hit: null,
			multiplier,
			payout: soloPayout(10, multiplier),
			status: "settled",
		});
		expect(await coinsOf(user)).toBe(90 + soloPayout(10, multiplier));
	});

	test("that cannot be paid leaves the round open", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const { gems, round } = await start(user);
		await reveal(user, round, gems[0]);
		armed = failOnCall(LedgerEntryModel, "insertMany");
		expect(await codeOf(cashOut(user, round))).toContain("failpoint");
		armed.restore();
		expect((await getSoloView("mines", user.id)).open?.number).toBe(round);
		await cashOut(user, round);
		expect(await coinsOf(user)).toBe(
			90 + soloPayout(10, minesMultiplier(3, 1))
		);
	});
});

test("the weekly reset of Lucky Coins gives an open bet back once", async () => {
	const user = await makeUser({ luckycoins: 100 });
	const { gems, round } = await start(user);
	await reveal(user, round, gems[0]);
	expect(await returnHeldCoins()).toBe(1);
	expect(await returnHeldCoins()).toBe(0);
	expect(await coinsOf(user)).toBe(100);
	expect(await codeOf(cashOut(user, round))).toBe("ROUND_NOT_FOUND");
	expect(
		await NotificationModel.countDocuments({ type: "mines.refunded" })
	).toBe(1);
	const own = await getOwnSoloRounds("mines", user.id, undefined, 10);
	expect(own.items[0]).toMatchObject({ payout: 10, status: "refunded" });
	expect(own.items[0]?.layout).toHaveLength(3);
	expect((await getSoloHistory("mines", undefined, 10)).items).toEqual([]);
	expect((await verifySoloRound("mines", round))?.matches).toBe(true);
});
