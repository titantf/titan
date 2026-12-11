// Fort Fortune under parallel calls against a real replica set: the same
// action sent twice, two players on one target, the sweep job against the
// player. Each test checks what must hold whatever the order: nothing is
// spent twice, an action resolves once (one hit row), coins are conserved
// between attacker and target, nobody is drained below their floor.
import { beforeEach, describe, expect, test } from "bun:test";
import { FORTUNE_RULES } from "@hype/contracts/fortune-catalog";
import { fortuneRaidFloor } from "@hype/contracts/fortune-rules";
import { FortuneBoardModel } from "@hype/db";

import { setupTestDb } from "../commerce/test-helpers";
import { expireFortunePending } from "./expire";
import {
	attackFortune,
	buildFortune,
	checkInFortune,
	getFortune,
	pickFortuneCrate,
	spinFortune,
} from "./fortune";
import type { Player } from "./test-helpers";
import {
	at,
	BLANK,
	boardOf,
	hitsOn,
	onlyCodes,
	opts,
	pendingAttack,
	player,
	race,
	resetFortune,
	rival,
	rolls,
	setBoard,
	T0,
} from "./test-helpers";

setupTestDb("fortune-race");
beforeEach(resetFortune);

const STASH = 10_400;
const knives = () => rolls(["knife", "knife", "knife"]);

/** `me` starts a raid on a fresh rival holding `STASH` coins. */
async function raiding() {
	const me = await player();
	const target = await rival({ coins: STASH });
	await spinFortune(me.id, 1, opts(T0, knives()));
	const pending = (await boardOf(me.userId))?.pending;
	if (pending?.kind !== "raid") {
		throw new Error("no raid started");
	}
	return { me, pending, target };
}

/** Attacker and target coins plus whatever sits in an open raid add up to the start. */
async function conserved(me: Player, target: Player) {
	const mine = await boardOf(me.userId);
	const theirs = await boardOf(target.userId);
	const open = mine?.pending?.crates ?? [];
	const unopened = open
		.filter((_, spot) => !mine?.pending?.opened.includes(spot))
		.reduce((a, b) => a + b, 0);
	return (mine?.coins ?? 0) + (theirs?.coins ?? 0) + unopened;
}

describe("the same action twice", () => {
	test("parallel spins never spend more than the tank holds", async () => {
		const p = await player();
		await setBoard(p, { spins: 3, spinsAt: T0 });
		const { codes, ok } = await race(6, () =>
			spinFortune(p.id, 1, opts(T0, rolls(BLANK)))
		);
		expect(ok).toBeLessThanOrEqual(3);
		onlyCodes(codes, ["NO_SPINS", "FORTUNE_BUSY"]);
		expect((await boardOf(p.userId))?.spins).toBe(3 - ok);
	});

	test("parallel first spins make one board", async () => {
		const p = await player();
		const { codes, ok } = await race(3, () =>
			spinFortune(p.id, 1, opts(T0, rolls(BLANK)))
		);
		expect(ok).toBeGreaterThanOrEqual(1);
		onlyCodes(codes, ["FORTUNE_BUSY"]);
		expect(await FortuneBoardModel.countDocuments({ userId: p.userId })).toBe(
			1
		);
		expect((await boardOf(p.userId))?.spins).toBe(FORTUNE_RULES.regenCap - ok);
	});

	test("a check-in pays once", async () => {
		const p = await player();
		await setBoard(p);
		const { codes, ok } = await race(4, () => checkInFortune(p.id, opts(T0)));
		expect(ok).toBe(1);
		onlyCodes(codes, ["ALREADY_CHECKED_IN", "FORTUNE_BUSY"]);
		expect((await boardOf(p.userId))?.spins).toBe(
			FORTUNE_RULES.regenCap + FORTUNE_RULES.checkInSpins
		);
	});

	test("coins for one stage build one stage", async () => {
		const p = await player();
		await setBoard(p, { coins: 300 });
		const { codes, ok } = await race(3, () =>
			buildFortune(p.id, "red-fort", opts(T0))
		);
		expect(ok).toBe(1);
		onlyCodes(codes, ["NO_COINS", "FORTUNE_BUSY"]);
		const board = await boardOf(p.userId);
		expect(board?.coins).toBe(100);
		expect(board?.landmarks[0]?.stage).toBe(1);
	});

	test("an attack lands once", async () => {
		const me = await player();
		const target = await rival();
		await setBoard(me, { pending: pendingAttack(target.userId) });
		const { codes, ok } = await race(3, () =>
			attackFortune(me.id, "red-fort", opts(T0))
		);
		expect(ok).toBe(1);
		onlyCodes(codes, ["NO_PENDING_ATTACK", "FORTUNE_BUSY"]);
		expect(await hitsOn(target.userId)).toHaveLength(1);
		expect((await boardOf(target.userId))?.hitsUnread).toBe(1);
		expect((await boardOf(me.userId))?.coins).toBe(
			FORTUNE_RULES.attackHitCoins
		);
	});
});

describe("raids", () => {
	test("one crate opened twice pays once", async () => {
		const { me, pending, target } = await raiding();
		const { codes, ok } = await race(3, () =>
			pickFortuneCrate(me.id, 2, opts(T0))
		);
		expect(ok).toBe(1);
		onlyCodes(codes, ["CRATE_OPENED", "FORTUNE_BUSY"]);
		const board = await boardOf(me.userId);
		expect(board?.pending?.opened).toEqual([2]);
		expect(board?.coins).toBe(pending.crates[2]);
		expect(await conserved(me, target)).toBe(STASH);
	});

	test("the last pick closes the raid once", async () => {
		const { me, target } = await raiding();
		await pickFortuneCrate(me.id, 0, opts(T0));
		await pickFortuneCrate(me.id, 1, opts(T0));
		const { codes, ok } = await race(2, (i) =>
			pickFortuneCrate(me.id, 2 + i, opts(T0))
		);
		expect(ok).toBe(1);
		onlyCodes(codes, ["NO_PENDING_RAID", "FORTUNE_BUSY"]);
		expect((await boardOf(me.userId))?.pending).toBeNull();
		expect(await hitsOn(target.userId)).toHaveLength(1);
		expect(await conserved(me, target)).toBe(STASH);
	});

	test("the sweep and the player close an old raid once", async () => {
		const { me, target } = await raiding();
		await pickFortuneCrate(me.id, 1, opts(T0));
		const late = at(FORTUNE_RULES.pendingMs + 60_000);
		await Promise.allSettled([
			expireFortunePending({ now: late }),
			getFortune(me.id, opts(late)),
			getFortune(me.id, opts(late)),
		]);
		// Whatever gave up on a conflict, the next look finishes the job.
		await getFortune(me.id, opts(late));
		expect((await boardOf(me.userId))?.pending).toBeNull();
		expect(await hitsOn(target.userId)).toHaveLength(1);
		expect(await conserved(me, target)).toBe(STASH);
	});

	test("raiders on one target never take the same coins", async () => {
		const target = await rival({ coins: STASH });
		const raiders = [await player(), await player(), await player()];
		await race(raiders.length, (i) =>
			spinFortune(raiders[i]?.id ?? "", 1, opts(T0, knives()))
		);
		const boards = await Promise.all(raiders.map((r) => boardOf(r.userId)));
		const pots = boards.map((b) =>
			(b?.pending?.crates ?? []).reduce((a, c) => a + c, 0)
		);
		const left = (await boardOf(target.userId))?.coins ?? 0;
		expect(pots.some((pot) => pot > 0)).toBe(true);
		expect(left + pots.reduce((a, b) => a + b, 0)).toBe(STASH);
		expect(left).toBeGreaterThanOrEqual(fortuneRaidFloor(0));
	});
});
