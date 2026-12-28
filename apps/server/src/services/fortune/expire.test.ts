// The sweep of old Fort Fortune actions when one board fails: the players
// after it still get theirs played out, and the run reports the failure.
import { beforeEach, expect, spyOn, test } from "bun:test";
import { FORTUNE_RULES } from "@hype/contracts/fortune-catalog";

import { setupTestDb } from "../commerce/test-helpers";
import { expireFortunePending } from "./expire";
import {
	at,
	boardOf,
	pendingAttack,
	player,
	resetFortune,
	rival,
	setBoard,
	T0,
} from "./test-helpers";

const pending = await import("./pending");

setupTestDb("fortune-expire");
beforeEach(resetFortune);

test("a board that fails does not hold up the boards after it", async () => {
	const target = await rival();
	const first = await player();
	const second = await player();
	const broken = await setBoard(first, {
		pending: pendingAttack(target.userId),
	});
	await setBoard(second, {
		pending: pendingAttack(target.userId, 1, at(1000)),
	});
	const late = new Date(T0.getTime() + FORTUNE_RULES.pendingMs + 60_000);

	const expire = pending.expirePending;
	const spy = spyOn(pending, "expirePending").mockImplementation(
		(ctx, board) =>
			String(board._id) === String(broken._id)
				? Promise.reject(new Error("test: this board fails"))
				: expire(ctx, board)
	);
	try {
		await expect(expireFortunePending({ now: late })).rejects.toThrow(
			"this board fails"
		);
	} finally {
		spy.mockRestore();
	}
	expect((await boardOf(second.userId))?.pending).toBeNull();
	expect((await boardOf(first.userId))?.pending).not.toBeNull();

	// Once it works again, the next run plays the first one out too.
	expect(await expireFortunePending({ now: late })).toEqual({
		expired: 1,
		skipped: 0,
	});
	expect((await boardOf(first.userId))?.pending).toBeNull();
});
