/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { LockerMatchMove } from "./locker-match";
import {
	dealLockerMatch,
	LOCKER_COUNT,
	LOCKER_KINDS,
	lockerMatchLegal,
	PAIRS,
	TRIES,
	viewLockerMatch,
} from "./locker-match";
import type { PayloadPushMove } from "./payload-push";
import {
	betterCall,
	CHECKPOINTS,
	dealPayloadPush,
	isRightCall,
	payloadPushLegal,
	SIGN_MAX,
	SIGN_MIN,
	viewPayloadPush,
} from "./payload-push";
import { applyMove, startPlay, viewPlay } from "./play";
import type { RewardPool } from "./rewards";
import { seededRng, shuffled, streamRng } from "./rng";
import {
	dealSupplyDrop,
	HAULS,
	supplyDropLegal,
	viewSupplyDrop,
} from "./supply-drop";

const POOL: RewardPool = {
	cosmetics: [],
	expPack: { id: "p", image: "", name: "EXP Pack", quality: "Rare", type: "" },
};

/**
 * Plays a locker layout with a perfect memory and no cap on tries: open a
 * known pair when there is one, else open a new locker and then its partner
 * if that was seen, else one more new locker.
 */
function perfectMemory(lockers: readonly string[]): LockerMatchMove[] {
	const moves: LockerMatchMove[] = [];
	const seen = new Set<number>();
	const matched = new Set<number>();
	const flip = (locker: number) => {
		moves.push({ locker });
		seen.add(locker);
	};
	const partnerOf = (locker: number) =>
		[...seen].find(
			(other) =>
				other !== locker &&
				!matched.has(other) &&
				lockers[other] === lockers[locker]
		);
	while (matched.size < lockers.length) {
		const known = [...seen].filter((i) => !matched.has(i));
		const unseen = lockers.flatMap((_, i) => (seen.has(i) ? [] : [i]));
		const ready = known.find((i) => partnerOf(i) !== undefined);
		const first = ready ?? unseen[0] ?? 0;
		flip(first);
		const second = partnerOf(first) ?? unseen.find((i) => i !== first) ?? 0;
		flip(second);
		if (lockers[first] === lockers[second]) {
			matched.add(first);
			matched.add(second);
		}
	}
	return moves;
}

describe("seeded generator", () => {
	test("same seed, same numbers; seed 0 works", () => {
		const a = seededRng(42);
		const b = seededRng(42);
		expect([a(), a(), a()]).toEqual([b(), b(), b()]);
		const zero = seededRng(0);
		expect(zero()).toBeGreaterThan(0);
		expect(shuffled(seededRng(7), [1, 2, 3, 4]).sort()).toEqual([1, 2, 3, 4]);
	});
});

describe("Supply Drop", () => {
	test("hides every crate until the pick, then shows all three", () => {
		const secret = dealSupplyDrop(seededRng(5));
		expect([...secret.crates].sort()).toEqual([...HAULS].sort());
		const before = viewSupplyDrop(secret, []);
		expect(before.done).toBe(false);
		expect(before.board.crates).toEqual([null, null, null]);
		const after = viewSupplyDrop(secret, [{ crate: 2 }]);
		expect(after.done).toBe(true);
		expect(after.board.crates).toEqual(secret.crates);
		expect(after.outcome).toBe(HAULS.indexOf(secret.crates[2] ?? "small"));
	});

	test("one pick only, and only crate 0 to 2", () => {
		expect(supplyDropLegal([], { crate: 1 })).toBe(true);
		expect(supplyDropLegal([], { crate: 3 })).toBe(false);
		expect(supplyDropLegal([], { crate: 0.5 })).toBe(false);
		expect(supplyDropLegal([{ crate: 1 }], { crate: 0 })).toBe(false);
	});

	test("each haul turns up about a third of the time in every crate", () => {
		const big = [0, 0, 0];
		for (let seed = 1; seed <= 3000; seed += 1) {
			const at = dealSupplyDrop(seededRng(seed)).crates.indexOf("big");
			big[at] = (big[at] ?? 0) + 1;
		}
		for (const count of big) {
			expect(count).toBeGreaterThan(900);
			expect(count).toBeLessThan(1100);
		}
	});
});

describe("Payload Push", () => {
	test("a tie counts as right", () => {
		expect(isRightCall(4, 4, "higher")).toBe(true);
		expect(isRightCall(4, 4, "lower")).toBe(true);
		expect(isRightCall(4, 5, "higher")).toBe(true);
		expect(isRightCall(4, 5, "lower")).toBe(false);
	});

	test("shows only the signs the cart has reached", () => {
		const secret = { signs: [5, 7, 2, 2, 9, 1] };
		const start = viewPayloadPush(secret, []);
		expect(start.board.signs).toEqual([5]);
		const two: PayloadPushMove[] = [{ guess: "higher" }, { guess: "lower" }];
		const mid = viewPayloadPush(secret, two);
		expect(mid.board.signs).toEqual([5, 7, 2]);
		expect(mid.board.position).toBe(2);
		expect(mid.done).toBe(false);
	});

	test("a wrong call stops the cart and shows the sign that stopped it", () => {
		const secret = { signs: [5, 7, 2, 2, 9, 1] };
		const moves: PayloadPushMove[] = [{ guess: "higher" }, { guess: "higher" }];
		const view = viewPayloadPush(secret, moves);
		expect(view.done).toBe(true);
		expect(view.board.stopped).toBe(true);
		expect(view.outcome).toBe(1);
		expect(view.board.signs).toEqual([5, 7, 2]);
		expect(payloadPushLegal(secret, moves, { guess: "lower" })).toBe(false);
	});

	test("five right calls reach the end of the line", () => {
		const secret = { signs: [5, 7, 2, 2, 9, 1] };
		const moves = secret.signs.slice(0, CHECKPOINTS).map((from, i) => ({
			guess: ((secret.signs[i + 1] ?? 0) >= from ? "higher" : "lower") as
				| "higher"
				| "lower",
		}));
		const view = viewPayloadPush(secret, moves);
		expect(view.done).toBe(true);
		expect(view.board.stopped).toBe(false);
		expect(view.outcome).toBe(CHECKPOINTS);
	});

	test("deals six signs from 1 to 9; the better call is the wide side", () => {
		const { signs } = dealPayloadPush(seededRng(11));
		expect(signs).toHaveLength(CHECKPOINTS + 1);
		for (const sign of signs) {
			expect(sign).toBeGreaterThanOrEqual(SIGN_MIN);
			expect(sign).toBeLessThanOrEqual(SIGN_MAX);
		}
		expect(betterCall(2)).toBe("higher");
		expect(betterCall(8)).toBe("lower");
	});
});

describe("Locker Match", () => {
	test("deals four pairs and shows no closed locker", () => {
		const secret = dealLockerMatch(seededRng(3));
		expect(secret.lockers).toHaveLength(LOCKER_COUNT);
		for (const kind of LOCKER_KINDS) {
			expect(secret.lockers.filter((k) => k === kind)).toHaveLength(2);
		}
		const { board } = viewLockerMatch(secret, []);
		expect(board.lockers.every((k) => k === null)).toBe(true);
		expect(board.triesLeft).toBe(TRIES);
	});

	test("a pair stays open; a miss stays up until the next pick", () => {
		const secret = {
			lockers: [
				"key",
				"gift",
				"key",
				"bottle",
				"gift",
				"sandvich",
				"bottle",
				"sandvich",
			] as const,
		};
		const s = { lockers: [...secret.lockers] };
		const one = viewLockerMatch(s, [{ locker: 0 }]);
		expect(one.board.open).toBe(0);
		expect(one.board.lockers[0]).toBe("key");
		expect(one.board.triesLeft).toBe(TRIES);
		const pair = viewLockerMatch(s, [{ locker: 0 }, { locker: 2 }]);
		expect(pair.board.pairs).toBe(1);
		expect(pair.board.matched[0] && pair.board.matched[2]).toBe(true);
		const miss = viewLockerMatch(s, [
			{ locker: 0 },
			{ locker: 2 },
			{ locker: 1 },
			{ locker: 3 },
		]);
		expect(miss.board.miss).toEqual([1, 3]);
		expect(miss.board.lockers[1]).toBe("gift");
		expect(miss.board.lockers[3]).toBe("bottle");
		expect(miss.board.triesLeft).toBe(TRIES - 2);
		const next = viewLockerMatch(s, [
			{ locker: 0 },
			{ locker: 2 },
			{ locker: 1 },
			{ locker: 3 },
			{ locker: 4 },
		]);
		expect(next.board.miss).toBeNull();
		expect(next.board.lockers[1]).toBeNull();
		expect(next.board.lockers[4]).toBe("gift");
	});

	test("refuses a matched locker, the open locker and a bad index", () => {
		const s = dealLockerMatch(seededRng(9));
		const first = [{ locker: 0 }];
		expect(lockerMatchLegal(s, first, { locker: 0 })).toBe(false);
		expect(lockerMatchLegal(s, first, { locker: 8 })).toBe(false);
		expect(lockerMatchLegal(s, first, { locker: 1 })).toBe(true);
	});

	test("a perfect memory always finds all four pairs within the tries", () => {
		let most = 0;
		for (let seed = 1; seed <= 4000; seed += 1) {
			const secret = dealLockerMatch(seededRng(seed));
			const moves = perfectMemory(secret.lockers);
			most = Math.max(most, moves.length / 2);
			expect(viewLockerMatch(secret, moves).outcome).toBe(PAIRS);
		}
		expect(most).toBe(TRIES);
	});

	test("misses on every try end the game with what was found", () => {
		const s = {
			lockers: [
				"key",
				"gift",
				"bottle",
				"sandvich",
				"key",
				"gift",
				"bottle",
				"sandvich",
			] as (typeof LOCKER_KINDS)[number][],
		};
		const moves = [0, 1, 0, 2, 0, 3, 1, 2, 1, 3, 2, 3, 4, 5, 4, 6].map(
			(locker) => ({
				locker,
			})
		);
		const view = viewLockerMatch(s, moves);
		expect(view.done).toBe(true);
		expect(view.outcome).toBe(0);
		expect(lockerMatchLegal(s, moves, { locker: 4 })).toBe(false);
	});
});

describe("a play record", () => {
	test("the view is worked out from the seed and the moves alone", () => {
		const start = startPlay("payload-push", "p1", 77);
		const moved = applyMove(start, { guess: "higher" });
		expect(moved).not.toBeNull();
		if (!moved) {
			return;
		}
		expect(viewPlay(moved, POOL)).toEqual(viewPlay({ ...moved }, POOL));
		expect(viewPlay(start, POOL).result).toBeNull();
	});

	test("refuses a move that belongs to another game", () => {
		expect(applyMove(startPlay("supply-drop", "p2", 1), { locker: 1 })).toBe(
			null
		);
		expect(applyMove(startPlay("locker-match", "p3", 1), { crate: 1 })).toBe(
			null
		);
	});

	test("the result and the rewards come only with the last choice", () => {
		const start = startPlay("supply-drop", "p4", 123);
		expect(viewPlay(start, POOL).done).toBe(false);
		const picked = applyMove(start, { crate: 1 });
		const view = picked && viewPlay(picked, POOL);
		expect(view?.done).toBe(true);
		expect(view?.result?.rewards[0]?.kind).toBe("gems");
		expect(picked && applyMove(picked, { crate: 0 })).toBeNull();
	});

	test("the reward roll does not depend on how the player moved", () => {
		const start = startPlay("locker-match", "p5", 900);
		const { lockers } = dealLockerMatch(streamRng(900, 0));
		const pairs = LOCKER_KINDS.map((kind) =>
			lockers.flatMap((k, i) => (k === kind ? [i] : []))
		);
		const finish = (order: number[]) => {
			let record = start;
			for (const locker of order) {
				record = applyMove(record, { locker }) ?? record;
			}
			return viewPlay(record, POOL).result;
		};
		const forwards = finish(pairs.flat());
		const backwards = finish([...pairs].reverse().flat());
		expect(forwards?.outcome).toBe(PAIRS);
		expect(backwards).toEqual(forwards);
	});
});
