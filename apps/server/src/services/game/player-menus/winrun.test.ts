// The `!winrun` menu (titantf/titan#213): start a run, see it, end it once. The
// rules themselves: ../win-run/win-run.test.ts.
//
// Run: bun test src/services/game/player-menus/winrun.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { WIN_RUN, WIN_RUN_TOP } from "@hype/contracts/win-run";
import { ProfileModel, WinRunModel } from "@hype/db";
import { PlayerMenuActResponse, PlayerMenuScreen } from "@hype/game-contract";

import type { App } from "../../../app";
import {
	A,
	getJson,
	resetPlayersChat,
	setupPlayersChat,
} from "../players-chat/testing";
import { createSimServer, type SimServer } from "../testing/sim";
import { MENU_WIDTH } from "./screen";

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupPlayersChat();
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	sim = await createSimServer(app);
	sim.connect(A);
	await sim.flush();
});

async function screenOf(page = ""): Promise<PlayerMenuScreen> {
	const { body, status } = await getJson(
		sim,
		`/players/${A}/menus/winrun?page=${encodeURIComponent(page)}`
	);
	expect(status).toBe(200);
	return PlayerMenuScreen.parse(body);
}

const pick = (action: string, key = crypto.randomUUID()) =>
	sim.request("POST", "/player-menu", {
		action,
		key,
		menu: "winrun",
		page: "",
		steamId: A,
	});

async function done(answer: Response) {
	expect(answer.status).toBe(200);
	return PlayerMenuActResponse.parse(await answer.json());
}

const gemsOf = async () =>
	(await ProfileModel.findOne({ steamId: A }).lean())?.gems ?? 0;

describe("the pages", () => {
	test("without a run: what it is, and a row to start one", async () => {
		const screen = await screenOf();
		expect(screen.rows.map(({ id }) => id)).toEqual([
			"start",
			"rewards",
			"rules",
		]);
		expect(screen.rows[0]?.off).toBe(false);
		expect(screen.text).toContain("3 runs left this week.");
		expect(screen.site).toBe("/win-run");
	});

	test("the rewards and the rules fit the menu", async () => {
		const rewards = await screenOf("rewards");
		expect(rewards.rows).toHaveLength(WIN_RUN_TOP);
		expect(rewards.rows.at(-1)?.text).toBe("10 wins: 5,000 XP and 125 gems");
		for (const { text } of rewards.rows) {
			expect(text.length).toBeLessThanOrEqual(MENU_WIDTH);
		}
		const rules = await screenOf("rules");
		expect(rules.text).toEndWith(
			"Slender Fortress, Idle servers, bots and duels do not count."
		);
	});
});

describe("a run", () => {
	test("start it, look at it, end it: paid once", async () => {
		const started = await done(await pick("start"));
		expect(started.screen.text).toStartWith("0 wins, 3 losses left.");
		await WinRunModel.updateOne(
			{ active: true, steamId: A },
			{ $set: { losses: 1, wins: 4 } }
		);
		const screen = await screenOf();
		expect(screen.text).toBe(
			[
				"4 wins, 2 losses left.",
				"Reward now: 800 XP and 15 gems.",
				"With 5 wins: 1,200 XP and 25 gems.",
			].join("\n\n")
		);
		const [end] = screen.rows;
		expect(end?.confirm).toStartWith("You get 800 XP and 15 gems.");
		const gems = await gemsOf();
		const { message } = await done(await pick(end?.id ?? ""));
		expect(message).toBe(
			"Win run over with 4 wins. You got 800 XP and 15 gems."
		);
		// The menu was still open: the row says the same and pays nothing more.
		await done(await pick(end?.id ?? ""));
		expect((await gemsOf()) - gems).toBe(15);
	});

	test("a week without runs left has no row to pick", async () => {
		for (let i = 0; i < WIN_RUN.runsPerWeek; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one run after the other
			await done(await pick("start"));
			const [end] = (await screenOf()).rows;
			await done(await pick(end?.id ?? ""));
		}
		const screen = await screenOf();
		expect(screen.rows[0]).toMatchObject({ id: "start", off: true });
		expect(screen.text).toContain("No runs left this week.");
		expect((await pick("start")).status).toBe(409);
	});

	test("a row that is not there is refused", async () => {
		expect((await pick("start:now")).status).toBe(400);
		expect((await pick("end:nope")).status).toBe(400);
		expect(await WinRunModel.countDocuments()).toBe(0);
	});
});
