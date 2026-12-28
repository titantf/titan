// The coins of Hold the Beat (#210): a stake is taken once and a round ends
// once, whatever comes twice, at the same time, too early or not at all.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import {
	RHYTHM_GRACE_MS,
	RHYTHM_LEAD_MS,
	RHYTHM_PAYING_ROUNDS,
	RHYTHM_ROUND_MS,
	type RhythmPress,
} from "@hype/contracts/rhythm-rules";
import {
	LedgerEntryModel,
	NotificationModel,
	RhythmRoundModel,
} from "@hype/db";

import { returnHeldCoins } from "../coinflip/return-held-coins";
import { getBlockers } from "../core/account-data/blockers";
import { type ArmedFailpoint, failOnCall } from "../market/testing/failpoint";
import { type RhythmRow, startRhythm } from "./rhythm";
import {
	endDueRhythm,
	endOverdueRhythm,
	finishRhythm,
	payingRhythmRounds,
} from "./rhythm-end";
import { unpackRhythm } from "./rhythm-notes";
import {
	getRhythm,
	getRhythmHistory,
	getRhythmReview,
	getRhythmRound,
} from "./rhythm-views";
import {
	clearCollections,
	codeOf,
	makeUser,
	profileOf,
	setupTestDb,
	type TestUser,
} from "./test-helpers";

const NOON = new Date("2026-12-24T12:00:00.000Z");
const after = (ms: number, from = NOON) => new Date(from.getTime() + ms);
const END = after(RHYTHM_ROUND_MS + 300);

let armed: ArmedFailpoint | null = null;
setupTestDb("rhythm");
beforeEach(clearCollections);
afterEach(() => {
	armed?.restore();
	armed = null;
});

const coinsOf = async (user: TestUser) =>
	(await profileOf(user.id))?.luckycoins;

async function open(user: TestUser): Promise<RhythmRow & { id: string }> {
	const round = await RhythmRoundModel.findOne({
		status: "open",
		userId: user.userId,
	})
		.orFail()
		.lean<RhythmRow>();
	return { ...round, id: String(round._id) };
}

/** Hands that hit every note, some a little early, some a little late. */
const byHand = (round: RhythmRow, share = 1): RhythmPress[] =>
	round.notes
		.map(unpackRhythm)
		.slice(0, Math.ceil(round.notes.length * share))
		.map(({ at, lane }, i) => ({ at: at + ((i * 7) % 41) - 20, lane }));
/** Every hit at the very same moment of its note. */
const byScript = (round: RhythmRow): RhythmPress[] =>
	round.notes.map(unpackRhythm).map(({ at, lane }) => ({ at: at + 12, lane }));

async function playRound(
	user: TestUser,
	coins: number,
	at: Date,
	presses: (round: RhythmRow) => RhythmPress[] = byHand
): Promise<void> {
	await startRhythm(user.id, { coins }, at);
	const round = await open(user);
	await finishRhythm(
		user.id,
		round.id,
		{ presses: presses(round) },
		after(RHYTHM_ROUND_MS + 300, at)
	);
}

describe("the start", () => {
	test("takes the coins once, also from two tabs at the same time", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const codes = await Promise.all(
			[1, 2, 3].map(() => codeOf(startRhythm(user.id, { coins: 20 }, NOON)))
		);
		expect(codes.sort()).toEqual(["OK", "ROUND_OPEN", "ROUND_OPEN"]);
		expect(await coinsOf(user)).toBe(80);
		expect(await RhythmRoundModel.countDocuments()).toBe(1);
	});

	test("without the coins there is no round", async () => {
		const user = await makeUser({ luckycoins: 5 });
		expect(await codeOf(startRhythm(user.id, { coins: 20 }, NOON))).toBe(
			"INSUFFICIENT"
		);
		expect(await coinsOf(user)).toBe(5);
		expect(await RhythmRoundModel.countDocuments()).toBe(0);
	});

	test("a round that ran out does not stand in the way, and is lost", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await startRhythm(user.id, { coins: 20 }, NOON);
		const later = after(RHYTHM_ROUND_MS + RHYTHM_GRACE_MS + 1);
		await endOverdueRhythm(user.id, later);
		await startRhythm(user.id, { coins: 10 }, later);
		expect(await coinsOf(user)).toBe(70);
	});

	test("an open round stops the deletion of the account", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await startRhythm(user.id, { coins: 20 }, NOON);
		const found = await getBlockers({ role: "user", userId: user.id });
		expect(found).toEqual([{ code: "rhythm", count: 1 }]);
	});
});

describe("the end", () => {
	test("a very good round pays 1.5 times the stake", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await playRound(user, 20, NOON);
		expect(await coinsOf(user)).toBe(110);
		const round = await RhythmRoundModel.findOne().lean<RhythmRow>();
		expect(round).toMatchObject({
			capped: false,
			outcome: "played",
			payout: 30,
			score: 1000,
			status: "settled",
			tooExact: false,
		});
	});

	test("a poor round pays nothing, no presses at all too", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await playRound(user, 20, NOON, (round) => byHand(round, 0.5));
		await playRound(user, 20, after(120_000), () => []);
		expect(await coinsOf(user)).toBe(60);
	});

	test("timing no person can hold gives the stake back at most", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await playRound(user, 20, NOON, byScript);
		expect(await coinsOf(user)).toBe(100);
		const { items } = await getRhythmReview(undefined, undefined, 10);
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({
			player: { id: user.id },
			round: { payout: 20, score: 1000, tooExact: true },
			spread: 0,
		});
	});

	test("too early is refused, and the round goes on", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await startRhythm(user.id, { coins: 20 }, NOON);
		const round = await open(user);
		const send = (at: Date) =>
			codeOf(finishRhythm(user.id, round.id, { presses: byHand(round) }, at));
		expect(await send(after(RHYTHM_LEAD_MS))).toBe("TOO_EARLY");
		expect(await send(after(RHYTHM_ROUND_MS - 1))).toBe("TOO_EARLY");
		expect(await coinsOf(user)).toBe(80);
		expect(await send(END)).toBe("OK");
		expect(await coinsOf(user)).toBe(110);
	});

	test("too late is a loss, whatever was hit", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await startRhythm(user.id, { coins: 20 }, NOON);
		const round = await open(user);
		const late = after(RHYTHM_ROUND_MS + RHYTHM_GRACE_MS + 1);
		const send = () =>
			codeOf(finishRhythm(user.id, round.id, { presses: byHand(round) }, late));
		expect(await send()).toBe("TOO_LATE");
		expect(await send()).toBe("ROUND_CLOSED");
		expect(await coinsOf(user)).toBe(80);
	});

	test("sent twice, or at the same time, it pays once", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await startRhythm(user.id, { coins: 20 }, NOON);
		const round = await open(user);
		const send = () =>
			codeOf(finishRhythm(user.id, round.id, { presses: byHand(round) }, END));
		const codes = await Promise.all([send(), send(), send()]);
		expect(codes.sort()).toEqual(["OK", "ROUND_CLOSED", "ROUND_CLOSED"]);
		expect(await send()).toBe("ROUND_CLOSED");
		expect(await coinsOf(user)).toBe(110);
		expect(
			await LedgerEntryModel.countDocuments({ reason: "casino.rhythm.won" })
		).toBe(1);
	});

	test("nobody ends the round of another player", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const other = await makeUser({ luckycoins: 100 });
		await startRhythm(user.id, { coins: 20 }, NOON);
		const { id } = await open(user);
		expect(await codeOf(finishRhythm(other.id, id, { presses: [] }, END))).toBe(
			"ROUND_NOT_FOUND"
		);
	});

	test("when the payout fails the round stays open and can be sent again", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await startRhythm(user.id, { coins: 20 }, NOON);
		const round = await open(user);
		const send = () =>
			finishRhythm(user.id, round.id, { presses: byHand(round) }, END);
		armed = failOnCall(LedgerEntryModel, "insertMany");
		expect(await codeOf(send())).toContain("failpoint");
		armed.restore();
		expect((await open(user)).id).toBe(round.id);
		expect(await coinsOf(user)).toBe(80);
		await send();
		expect(await coinsOf(user)).toBe(110);
	});
});

describe("ten paying rounds a day", () => {
	test("the eleventh gives the stake back, the next day pays again", async () => {
		const user = await makeUser({ luckycoins: 100 });
		for (let i = 0; i < RHYTHM_PAYING_ROUNDS + 1; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one round after the other
			await playRound(user, 20, after(i * 60_000));
		}
		expect(await coinsOf(user)).toBe(200);
		const last = await RhythmRoundModel.findOne()
			.sort({ createdAt: -1 })
			.lean<RhythmRow>();
		expect(last).toMatchObject({ capped: true, payout: 20, score: 1000 });
		expect(await payingRhythmRounds(user.userId, after(3_600_000))).toBe(0);
		await playRound(user, 20, after(13 * 3_600_000));
		expect(await coinsOf(user)).toBe(210);
	});

	test("rounds without a profit do not use one up", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await playRound(user, 20, NOON, byScript);
		await playRound(user, 20, after(60_000), () => []);
		expect(await payingRhythmRounds(user.userId, after(120_000))).toBe(
			RHYTHM_PAYING_ROUNDS
		);
	});
});

describe("without a result", () => {
	test("the job ends the round as a loss, once", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await startRhythm(user.id, { coins: 20 }, NOON);
		expect((await endDueRhythm(END)).ended).toBe(0);
		const due = after(RHYTHM_ROUND_MS + RHYTHM_GRACE_MS + 1);
		const runs = await Promise.all([endDueRhythm(due), endDueRhythm(due)]);
		expect(runs.reduce((sum, run) => sum + run.ended, 0)).toBe(1);
		expect(await coinsOf(user)).toBe(80);
		const { items } = await getRhythmHistory(user.id, undefined, 10);
		expect(items[0]).toMatchObject({ outcome: "timeout", payout: 0, score: 0 });
	});

	test("the weekly reset of Lucky Coins gives them back once", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await startRhythm(user.id, { coins: 20 }, NOON);
		const round = await open(user);
		expect(await returnHeldCoins(after(5000))).toBe(1);
		expect(await returnHeldCoins(after(6000))).toBe(0);
		expect(await coinsOf(user)).toBe(100);
		expect(
			await codeOf(
				finishRhythm(user.id, round.id, { presses: byHand(round) }, END)
			)
		).toBe("ROUND_CLOSED");
		expect(await coinsOf(user)).toBe(100);
		expect(
			await NotificationModel.countDocuments({ type: "rhythm.refunded" })
		).toBe(1);
	});
});

describe("what the pages show", () => {
	test("a round that runs, with its time so far, to its player only", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await startRhythm(user.id, { coins: 20 }, new Date(Date.now() - 3000));
		const { open: running, paying } = await getRhythm(user.id);
		expect(running?.coins).toBe(20);
		expect(running?.elapsed).toBeGreaterThanOrEqual(3000);
		expect(running?.notes.length).toBeGreaterThan(50);
		expect(paying).toBe(RHYTHM_PAYING_ROUNDS);
		// A visitor sees what a player starts the day with.
		expect(await getRhythm(null)).toEqual({
			open: null,
			paying: RHYTHM_PAYING_ROUNDS,
		});
	});

	test("the hit list of a round, for its player and for staff", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const other = await makeUser();
		await playRound(user, 20, NOON, (round) => [
			...byHand(round, 0.8),
			{ at: 100, lane: 3 },
		]);
		const { items } = await getRhythmHistory(user.id, undefined, 10);
		const id = String(items[0]?.id);
		const own = await getRhythmRound(user.id, id);
		expect(own.loose).toEqual([{ at: 100, lane: 3 }]);
		expect(own.hits.filter((hit) => hit.offset === null)).toHaveLength(
			own.round.missed
		);
		expect(own.hits[0]?.offset).toBe(-20);
		expect(await getRhythmRound(null, id)).toEqual(own);
		expect(await codeOf(getRhythmRound(other.id, id))).toBe("ROUND_NOT_FOUND");
		const all = await getRhythmReview(user.id, undefined, 10);
		expect(all.items).toHaveLength(1);
		expect((await getRhythmReview(undefined, undefined, 10)).items).toEqual([]);
	});

	test("a round that runs is in no list", async () => {
		const user = await makeUser({ luckycoins: 100 });
		await startRhythm(user.id, { coins: 20 }, NOON);
		const { id } = await open(user);
		const history = await getRhythmHistory(user.id, undefined, 10);
		expect(history.items).toEqual([]);
		expect(await codeOf(getRhythmRound(null, id))).toBe("ROUND_NOT_FOUND");
	});
});
