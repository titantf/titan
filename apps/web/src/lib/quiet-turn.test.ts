import { describe, expect, test } from "bun:test";

import {
	BUSY_SHARE,
	createQuietTurn,
	QUIET_LOOK_MS,
	QUIET_MAX_WAIT_MS,
} from "./quiet-turn";

function setup() {
	const state = { busy: 0, now: 1_800_000_000_000 };
	const lines: string[] = [];
	const quiet = createQuietTurn(
		() => state.busy,
		(text) => lines.push(text),
		() => state.now
	);
	const opened: number[] = [];
	/** Opens `count` pages now; their numbers land in `opened`. */
	const visit = async (count: number) => {
		for (let page = 0; page < count; page += 1) {
			const turn = quiet.turn();
			if (turn) {
				turn.then(() => opened.push(page));
			} else {
				opened.push(page);
			}
		}
		await Promise.resolve();
	};
	const look = async (times = 1) => {
		for (let at = 0; at < times; at += 1) {
			state.now += QUIET_LOOK_MS;
			quiet.look();
		}
		await Promise.resolve();
	};
	return { lines, look, opened, state, visit };
}

describe("signed-out profiles step back while the process is busy", () => {
	test("one page on a quiet site opens at once", async () => {
		const { look, opened, visit } = setup();
		await visit(1);
		await look();
		await visit(1);
		expect(opened).toEqual([0, 0]);
	});

	test("pages that come together open one by one, in order", async () => {
		const { look, opened, visit } = setup();
		await visit(4);
		expect(opened).toEqual([0]);
		await look();
		expect(opened).toEqual([0, 1]);
		await look(2);
		expect(opened).toEqual([0, 1, 2, 3]);
	});

	test("nobody opens in a busy moment, and the line goes on after it", async () => {
		const { lines, look, opened, state, visit } = setup();
		state.busy = BUSY_SHARE + 0.1;
		await look();
		await visit(2);
		await look(5);
		expect(opened).toEqual([]);
		state.busy = 0.2;
		await look(2);
		expect(opened).toEqual([0, 1]);
		expect(lines).toEqual(["[crawl] busy moments, profiles that waited: 2"]);
	});

	test("nobody waits longer than the limit", async () => {
		const { look, opened, state, visit } = setup();
		state.busy = 1;
		await look();
		await visit(30);
		await look(QUIET_MAX_WAIT_MS / QUIET_LOOK_MS - 1);
		expect(opened).toEqual([]);
		await look();
		expect(opened).toHaveLength(30);
	});
});
