// Win runs end to end (titantf/titan#213): finished rounds and MvM missions
// count once in the run of a player, a run ends and pays once, and a week has
// so many runs. Which rounds count: ./rounds.test.ts.
//
// Run: bun test src/services/game/win-run
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { WIN_RUN, WIN_RUN_TOP, winRunPrize } from "@hype/contracts/win-run";
import {
	InventoryItemModel,
	LedgerEntryModel,
	ProfileModel,
	StoreItemModel,
	WinRunModel,
} from "@hype/db";

import type { App } from "../../../app";
import { seedChests } from "../economy/economy.fixtures";
import {
	A,
	B,
	complete,
	mvmServer,
	oneRobot,
	playWaves,
	RUN,
	run as send,
	WAVES,
} from "../testing/mvm";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { endWinRun, startWinRun, winRunSummary } from "./runs";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SECONDS = 600;
const NOTICE = "winrun.result";

let app: App;

setDefaultTimeout(60_000);

beforeAll(async () => {
	app = await setupGameTests();
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await seedChests();
});

async function playerOf(steamId: string) {
	const profile = await ProfileModel.findOne({ steamId }).lean();
	if (!profile) {
		throw new Error(`no profile of ${steamId}`);
	}
	return { steamId, userId: profile.userId };
}

/** A run that began before every game of the test. */
const begin = async (steamId = A, at = new Date(Date.now() - 3 * HOUR)) =>
	await startWinRun(await playerOf(steamId), at);

const runOf = (steamId = A) =>
	WinRunModel.findOne({ steamId }).sort({ startedAt: -1 }).lean();

const scoreOf = async (steamId = A) => {
	const run = await runOf(steamId);
	return `${run?.wins}-${run?.losses}`;
};

/** What the account of a player holds. */
async function wealth(steamId = A) {
	const { userId } = await playerOf(steamId);
	const profile = await ProfileModel.findOne({ userId }).lean();
	return {
		chests: await InventoryItemModel.countDocuments({ userId }),
		gems: profile?.gems ?? 0,
		xp: profile?.score ?? 0,
	};
}

async function gained(before: Awaited<ReturnType<typeof wealth>>, steamId = A) {
	const now = await wealth(steamId);
	return {
		chests: now.chests - before.chests,
		gems: now.gems - before.gems,
		xp: now.xp - before.xp,
	};
}

const others = (team: 2 | 3, count: number) =>
	Array.from({ length: count }, (_, index) => ({
		left: false,
		seconds: SECONDS,
		steamId: `7656119800001${team}0${String(index).padStart(2, "0")}`,
		team,
	}));

/** A round A plays on RED, with enough players around. */
const round = (winner: "blu" | "red", me: Record<string, unknown> = {}) => ({
	humans: 8,
	map: "pl_upward",
	played: [
		{ left: false, seconds: SECONDS, steamId: A, team: 2, ...me },
		...others(2, 3),
		...others(3, 4),
	],
	players: [],
	seconds: SECONDS,
	winner,
});

/** Plays rounds one after the other: true is a win. */
async function play(sim: SimServer, wins: readonly boolean[]) {
	for (const win of wins) {
		sim.emit("maps.round.end", null, round(win ? "red" : "blu"));
		// biome-ignore lint/performance/noAwaitInLoops: one round after the other
		await sim.flush();
	}
}

const won = (count: number) => new Array<boolean>(count).fill(true);
const lost = (count: number) => new Array<boolean>(count).fill(false);

async function server(
	options?: Parameters<typeof createSimServer>[1]
): Promise<SimServer> {
	const sim = await createSimServer(app, options);
	sim.connect(A);
	await sim.flush();
	return sim;
}

describe("counting", () => {
	test("wins and losses, and the line for the chat", async () => {
		const sim = await server();
		await begin();
		await play(sim, [true, false]);
		expect(await scoreOf()).toBe("1-1");
		sim.emit("maps.round.end", null, round("red"));
		const { responses } = await sim.flush();
		expect(await scoreOf()).toBe("2-1");
		const notices = JSON.stringify(responses.map(({ body }) => body));
		expect(notices).toContain(NOTICE);
		expect(notices).toContain(
			"Win run: won. 2 wins, 2 losses left. Next reward: 500 XP and 10 gems."
		);
		expect((await runOf())?.games).toHaveLength(3);
	});

	test("a round that is sent again counts once", async () => {
		const sim = await server();
		await begin();
		sim.emit("maps.round.end", null, round("red"));
		await sim.flush({ duplicate: true });
		expect(await scoreOf()).toBe("1-0");
		sim.emit("maps.round.end", null, round("red"));
		await sim.flush({ concurrent: 3 });
		await sim.drain();
		expect(await scoreOf()).toBe("2-0");
	});

	test("a round that began before the run does not count", async () => {
		const sim = await server();
		await begin(A, new Date(Date.now() - (SECONDS * 1000) / 2));
		await play(sim, [true, false]);
		expect(await scoreOf()).toBe("0-0");
	});

	test("leaving never wins, but still loses", async () => {
		const sim = await server();
		await begin();
		sim.emit("maps.round.end", null, round("red", { left: true }));
		await sim.flush();
		expect(await scoreOf()).toBe("0-0");
		sim.emit("maps.round.end", null, round("blu", { left: true }));
		await sim.flush();
		expect(await scoreOf()).toBe("0-1");
	});

	test("idle servers and servers of others do not count", async () => {
		const idle = await server({ tags: ["idle"] });
		await begin();
		await play(idle, [true, false]);
		const community = await createSimServer(app, { trust: "community" });
		await play(community, [true, false]);
		expect(await scoreOf()).toBe("0-0");
	});

	test("rounds of an older plugin build change nothing", async () => {
		const sim = await server();
		await begin();
		const { played: _, ...old } = round("red");
		const row = sim.emit("maps.round.end", null, old);
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(row.seq))?.status).toBe("applied");
		expect(await scoreOf()).toBe("0-0");
	});
});

describe("the end of a run", () => {
	test("the third loss ends it and pays the wins so far, once", async () => {
		const sim = await server();
		await begin();
		const before = await wealth();
		await play(sim, [...won(4), ...lost(2)]);
		expect(await gained(before)).toEqual({ chests: 0, gems: 0, xp: 0 });
		sim.emit("maps.round.end", null, round("blu"));
		await sim.flush({ duplicate: true });
		expect(await runOf()).toMatchObject({
			active: false,
			end: "losses",
			losses: WIN_RUN.lossLimit,
			paid: winRunPrize(4),
			wins: 4,
		});
		expect(await gained(before)).toEqual({ chests: 0, gems: 15, xp: 800 });
		// It is over: the next round is in no run.
		await play(sim, [true]);
		expect(await scoreOf()).toBe("4-3");
		expect(await gained(before)).toEqual({ chests: 0, gems: 15, xp: 800 });
	});

	test("every win: the full reward with its chest", async () => {
		const sim = await server();
		await begin();
		const before = await wealth();
		await play(sim, won(WIN_RUN_TOP));
		expect(await runOf()).toMatchObject({ active: false, end: "top" });
		expect(await gained(before)).toEqual({ chests: 1, gems: 125, xp: 5000 });
	});

	test("no chest in the shop: the rest is paid, and the run shows it", async () => {
		const sim = await server();
		await StoreItemModel.deleteMany({});
		await begin();
		const before = await wealth();
		await play(sim, won(WIN_RUN_TOP));
		expect((await runOf())?.paid).toEqual({ chest: null, gems: 125, xp: 5000 });
		expect(await gained(before)).toEqual({ chests: 0, gems: 125, xp: 5000 });
	});

	test("three losses without a win pay nothing", async () => {
		const sim = await server();
		await begin();
		const before = await wealth();
		await play(sim, lost(3));
		expect(await runOf()).toMatchObject({ end: "losses", paid: null });
		expect(await gained(before)).toEqual({ chests: 0, gems: 0, xp: 0 });
	});

	test("the player ends it, twice at once: paid once", async () => {
		const sim = await server();
		await begin();
		await play(sim, won(3));
		const before = await wealth();
		const player = await playerOf(A);
		const id = String((await runOf())?._id);
		const both = await Promise.all([
			endWinRun(player, id),
			endWinRun(player, id),
		]);
		for (const { ended } of both) {
			expect(ended).toMatchObject({ end: "stopped", wins: 3 });
		}
		expect(await gained(before)).toEqual({ chests: 0, gems: 10, xp: 500 });
		expect(
			await LedgerEntryModel.countDocuments({
				reason: "site:challenges.winRun",
				currency: "gems",
				userId: player.userId,
			})
		).toBe(1);
	});

	test("the run of somebody else can not be ended", async () => {
		const sim = await server();
		sim.connect(B);
		await sim.flush();
		await begin();
		const id = String((await runOf())?._id);
		await expect(endWinRun(await playerOf(B), id)).rejects.toMatchObject({
			code: "WIN_RUN_NOT_FOUND",
		});
		expect((await runOf())?.active).toBe(true);
	});
});

describe("the runs of a week", () => {
	// A Wednesday, and the Sunday and Monday after it.
	const WEDNESDAY = new Date("2027-03-10T12:00:00Z");
	const SUNDAY = new Date("2027-03-14T12:00:00Z");
	const MONDAY = new Date("2027-03-15T12:00:00Z");

	const startAt = async (now: Date) => {
		const { run } = await startWinRun(await playerOf(A), now);
		return run?.id ?? "";
	};
	const stopAt = async (id: string, now: Date) =>
		await endWinRun(await playerOf(A), id, now);
	const leftAt = async (now: Date) =>
		(await winRunSummary(await playerOf(A), now)).week.left;

	test("one at a time, also for two starts at once", async () => {
		await server();
		const starts = await Promise.allSettled([
			startAt(WEDNESDAY),
			startAt(WEDNESDAY),
		]);
		expect(starts.filter(({ status }) => status === "fulfilled")).toHaveLength(
			1
		);
		await expect(startAt(WEDNESDAY)).rejects.toMatchObject({
			code: "WIN_RUN_ACTIVE",
		});
		expect(await WinRunModel.countDocuments()).toBe(1);
	});

	test("three a week, new ones on Monday", async () => {
		await server();
		for (let i = 0; i < WIN_RUN.runsPerWeek; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one run after the other
			await stopAt(await startAt(WEDNESDAY), WEDNESDAY);
		}
		expect(await leftAt(SUNDAY)).toBe(0);
		await expect(startAt(SUNDAY)).rejects.toMatchObject({
			code: "WIN_RUN_WEEK_DONE",
		});
		expect(await leftAt(MONDAY)).toBe(WIN_RUN.runsPerWeek);
	});

	test("a run taken into the next week counts there too", async () => {
		await server();
		const kept = await startAt(SUNDAY);
		await stopAt(kept, MONDAY);
		// Or a week could pay four runs.
		expect(await leftAt(MONDAY)).toBe(WIN_RUN.runsPerWeek - 1);
		await stopAt(await startAt(MONDAY), MONDAY);
		await stopAt(await startAt(MONDAY), MONDAY);
		await expect(startAt(MONDAY)).rejects.toMatchObject({
			code: "WIN_RUN_WEEK_DONE",
		});
		expect(await leftAt(new Date(MONDAY.getTime() + 7 * DAY))).toBe(
			WIN_RUN.runsPerWeek
		);
	});
});

describe("MvM missions", () => {
	/** The same wave, lost by both. */
	const loseWave = (
		sim: SimServer,
		sessionKey: string,
		over: { load?: ReturnType<typeof oneRobot> } = {}
	) =>
		send(sim, "mvm.wave", {
			...RUN,
			durationSec: 90,
			players: [A, B].map((steamId) => ({ class: 1, steamId })),
			sessionKey,
			success: false,
			wave: 1,
			...over,
		});

	test("a finished mission is a win for both, once", async () => {
		const sim = await mvmServer(app);
		await begin(A);
		await begin(B);
		await playWaves(sim, "session-one");
		await send(sim, "mvm.mission.complete", complete("session-one"));
		expect(await scoreOf(A)).toBe("1-0");
		expect(await scoreOf(B)).toBe("1-0");
		expect((await runOf(A))?.games[0]).toMatchObject({
			kind: "mission",
			map: RUN.map,
			won: true,
		});
	});

	test("too short, or alone: nothing", async () => {
		const sim = await mvmServer(app);
		await begin(A);
		await playWaves(sim, "session-short");
		await send(
			sim,
			"mvm.mission.complete",
			complete("session-short", { durationSec: WIN_RUN.mission.minSeconds - 1 })
		);
		await playWaves(sim, "session-alone", 0);
		await send(
			sim,
			"mvm.mission.complete",
			complete("session-alone", { players: [A] })
		);
		expect(await scoreOf(A)).toBe("0-0");
	});

	test("a mission too short for full rewards counts neither way", async () => {
		const sim = await mvmServer(app);
		await begin(A);
		const load = oneRobot();
		await playWaves(sim, "session-tiny");
		await send(sim, "mvm.mission.complete", complete("session-tiny", { load }));
		expect(await scoreOf(A)).toBe("0-0");
		await loseWave(sim, "session-lost", { load });
		await loseWave(sim, "session-lost", { load });
		await loseWave(sim, "session-lost", { load });
		expect(await scoreOf(A)).toBe("0-0");
	});

	test("three lost waves are one loss, and no win after them", async () => {
		const sim = await mvmServer(app);
		await begin(A);
		await loseWave(sim, "session-hard");
		await loseWave(sim, "session-hard");
		expect(await scoreOf(A)).toBe("0-0");
		await loseWave(sim, "session-hard");
		expect(await scoreOf(A)).toBe("0-1");
		await loseWave(sim, "session-hard");
		await playWaves(sim, "session-hard", WAVES);
		await send(sim, "mvm.mission.complete", complete("session-hard"));
		expect(await scoreOf(A)).toBe("0-1");
	});
});
