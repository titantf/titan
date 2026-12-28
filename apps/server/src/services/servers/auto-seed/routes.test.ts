// Auto seed (#1691) through the real app: the game routes (presence, the
// player's setting, one kept place per move, stop), the limit of players per
// server, the launcher going first, and the extra XP on a playtime flush.
import { beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";
import { AUTO_SEED_DEFAULT_RULES } from "@hype/contracts/auto-seed";
import {
	AutoSeedModel,
	GamePlayerStateModel,
	GameServerModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import { AutoSeedAskResponse } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../../game/testing/setup";
import { createSimServer, type SimServer } from "../../game/testing/sim";
import { clearCache } from "../../stats/cache";
import { seedLive } from "../live-state/testing";
import { nextAutoSeed, stopAutoSeed } from "./service";
import { afkIsNoHelp } from "./xp";

const A = "76561198000000211";
const B = "76561198000000212";

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["AutoSeed", "AutoSeedTurn"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	clearCache();
});

/** Live state of `sim`: `people` there, the ones in `afk` among them. */
const live = (sim: SimServer, people: number, afk: string[] = []) =>
	seedLive(new mongoose.Types.ObjectId(sim.serverId), {
		hostname: "Titan Test",
		map: "pl_upward",
		playerList: afk.map((steamId) => ({
			afk: true,
			class: 1,
			name: "Player",
			score: 0,
			sessionTime: 600,
			steamId,
			team: 2,
		})),
		players: people,
		slots: 24,
	});

async function join(sim: SimServer, steamId: string, on = true, at?: number) {
	sim.connect(steamId, "Player", at);
	await sim.flush();
	await ProfileModel.updateOne(
		{ steamId },
		{ $set: { "gameSettings.autoSeed": on } }
	);
	const profile = await ProfileModel.findOne({ steamId }).lean();
	if (!profile?.userId) {
		throw new Error("no profile");
	}
	return profile.userId;
}

async function ask(
	sim: SimServer,
	steamId: string,
	roundRunning = false,
	canMove = true
) {
	const res = await sim.request("POST", `/players/${steamId}/auto-seed`, {
		canMove,
		regions: [],
		roundRunning,
	});
	expect(res.status).toBe(200);
	return AutoSeedAskResponse.parse(await res.json());
}

describe("POST /players/:steamId64/auto-seed", () => {
	test("only for a player here who switched it on", async () => {
		const here = await createSimServer(app);
		const absent = await here.request("POST", `/players/${A}/auto-seed`, {
			canMove: true,
			regions: [],
			roundRunning: false,
		});
		expect(absent.status).toBe(403);
		await join(here, A, false);
		await live(here, 14, [A]);
		expect(await ask(here, A)).toMatchObject({ action: "none", reason: "off" });
		expect(await AutoSeedModel.countDocuments()).toBe(0);
	});

	test("moves from a busy server after the round and keeps one place", async () => {
		const here = await createSimServer(app);
		// Two words: a one-word name is a host name, and players get that as the address.
		const quiet = await createSimServer(app, { name: "Quiet Server" });
		const userId = await join(here, A);
		await live(here, 14, [A]);
		await live(quiet, 1);
		expect(await ask(here, A, true)).toMatchObject({
			action: "stay",
			reason: "roundRunning",
		});
		// Joined from the Internet tab: TF2 does not let the server move them.
		expect(await ask(here, A, false, false)).toMatchObject({
			action: "stay",
			reason: "noBetterServer",
		});
		const move = await ask(here, A);
		const { address } = (await GameServerModel.findById(
			quiet.serverId
		).lean()) as { address: string };
		expect(move).toMatchObject({
			action: "move",
			activePlayers: 1,
			address,
			boostEndsAt: 12,
			boostPercent: 92,
			boostXpLeft: AUTO_SEED_DEFAULT_RULES.boostDailyXp,
		});
		const kept = await AutoSeedModel.findOne({ userId }).lean();
		expect(kept?.moves).toHaveLength(1);
		// The same question again: the same place, no second move, not kept longer.
		expect((await ask(here, A)).address).toBe(address);
		const again = await AutoSeedModel.findOne({ userId }).lean();
		expect(again?.moves).toHaveLength(1);
		expect(again?.reservedUntil).toEqual(kept?.reservedUntil as Date);
		// On the new server the plugin hears that Auto seed brought them.
		await join(quiet, A);
		await live(quiet, 2, [A]);
		expect(await ask(quiet, A)).toMatchObject({
			action: "stay",
			arrived: true,
			reason: "helping",
		});
		expect(await AutoSeedModel.findOne({ userId }).lean()).toMatchObject({
			reservedUntil: null,
		});
	});

	test("stop frees the place and gives the move back", async () => {
		const here = await createSimServer(app);
		const quiet = await createSimServer(app);
		const userId = await join(here, A);
		await live(here, 14, [A]);
		await live(quiet, 1);
		expect((await ask(here, A)).action).toBe("move");
		const stop = await here.request("POST", `/players/${A}/auto-seed/stop`, {});
		expect(stop.status).toBe(200);
		expect(await AutoSeedModel.findOne({ userId }).lean()).toMatchObject({
			askedAt: null,
			moves: [],
			reservedUntil: null,
		});
	});

	test("stays where players are needed", async () => {
		const here = await createSimServer(app);
		await join(here, A);
		await live(here, 3, [A]);
		expect(await ask(here, A)).toMatchObject({
			action: "stay",
			activePlayers: 2,
			boostPercent: 84,
			reason: "helping",
		});
	});
});

describe("servers an AFK player cannot help", () => {
	test("idle servers and modes that put AFK players in spectator", () => {
		expect(afkIsNoHelp("trade_x", ["Idle"], "Titan")).toBe(true);
		expect(afkIsNoHelp("pl_upward", [], "Titan Dodgeball")).toBe(true);
		expect(afkIsNoHelp("vsh_distillery", [], "Titan")).toBe(true);
		expect(afkIsNoHelp("mvm_decoy", ["MvM"], "Titan MvM")).toBe(false);
	});
});

/**
 * Holds the write of the place of `userId` until `open()`. `reached` is done
 * when that write is about to go out.
 */
function holdPlaceOf(userId: mongoose.Types.ObjectId) {
	const gate = Promise.withResolvers<void>();
	const reached = Promise.withResolvers<void>();
	const real = AutoSeedModel.findOneAndUpdate.bind(AutoSeedModel) as (
		...args: unknown[]
	) => { exec: () => Promise<unknown> };
	const spy = spyOn(AutoSeedModel, "findOneAndUpdate");
	spy.mockImplementation(((...args: unknown[]) => {
		const [filter, update] = args as [
			{ userId?: unknown },
			{ $set?: { reservedAt?: Date } },
		];
		const query = real(...args);
		if (update.$set?.reservedAt && String(filter.userId) === String(userId)) {
			const exec = query.exec.bind(query);
			query.exec = async () => {
				reached.resolve();
				await gate.promise;
				return await exec();
			};
		}
		return query;
	}) as never);
	return {
		open: () => gate.resolve(),
		reached: reached.promise,
		restore: () => spy.mockRestore(),
	};
}

describe("limits", () => {
	// #3907: the first one had its time, but its place was written after the
	// others had counted. They did not see it, and it did not count them.
	test("the one that asked first and writes last does not go over the limit", async () => {
		const quiet = await createSimServer(app);
		await live(quiet, 0);
		const max = AUTO_SEED_DEFAULT_RULES.maxSeedersPerServer;
		const askAs = (userId: mongoose.Types.ObjectId) =>
			nextAutoSeed({ current: null, pings: {}, source: "launcher", userId });
		const slow = new mongoose.Types.ObjectId();
		const held = holdPlaceOf(slow);
		try {
			const first = askAs(slow);
			await held.reached;
			const others = Promise.all(
				Array.from({ length: max }, () => askAs(new mongoose.Types.ObjectId()))
			);
			// They either finish now or wait for the first one's turn to end.
			await Promise.race([others, sleep(2000)]);
			held.open();
			const answers = [await first, ...(await others)];
			expect(
				answers.filter(({ answer }) => answer.action === "move")
			).toHaveLength(max);
			expect(
				await AutoSeedModel.countDocuments({
					reservedUntil: { $gt: new Date() },
				})
			).toBe(max);
		} finally {
			held.open();
			held.restore();
		}
	}, 30_000);

	test("no more Auto seed players on a server than allowed", async () => {
		const quiet = await createSimServer(app);
		await live(quiet, 0);
		const input = { current: null, pings: {}, source: "launcher" as const };
		const answers = await Promise.all(
			Array.from(
				{ length: AUTO_SEED_DEFAULT_RULES.maxSeedersPerServer + 2 },
				() => nextAutoSeed({ ...input, userId: new mongoose.Types.ObjectId() })
			)
		);
		const moved = answers.filter(({ answer }) => answer.action === "move");
		expect(moved.length).toBeLessThanOrEqual(
			AUTO_SEED_DEFAULT_RULES.maxSeedersPerServer
		);
		expect(moved.length).toBeGreaterThan(0);
		expect(JSON.stringify(answers.map((a) => a.answer))).not.toContain(
			"address"
		);
	});

	test("the game leaves an account alone that the launcher asks for", async () => {
		const here = await createSimServer(app);
		const userId = await join(here, A);
		await live(here, 14, [A]);
		await nextAutoSeed({
			current: here.serverId,
			pings: {},
			source: "launcher",
			userId,
		});
		expect((await ask(here, A)).reason).toBe("launcher");
		await stopAutoSeed(userId, "launcher");
		expect((await ask(here, A)).reason).not.toBe("launcher");
	});
});

describe("extra XP", () => {
	const flush = async (sim: SimServer, steamId: string) => {
		const now = sim.now();
		sim.counter(steamId, "playtime:red", 540);
		sim.flushCounters(steamId, { from: now - 540, to: now });
		await sim.flush();
		const state = await GamePlayerStateModel.findOne({ steamId }).lean<{
			accrual: { autoSeedXpToday?: number; timeXpToday?: number };
		}>();
		return state?.accrual;
	};

	test("paid on a server that needs players, only to who asked, up to the day's limit", async () => {
		const here = await createSimServer(app);
		const start = here.now() - 560;
		await join(here, A, true, start);
		await join(here, B, true, start);
		await live(here, 2, [A, B]);
		expect(await ask(here, A)).toMatchObject({
			boostPercent: 100,
			reason: "helping",
		});
		const paid = await flush(here, A);
		expect(paid?.timeXpToday).toBeGreaterThan(0);
		expect(paid?.autoSeedXpToday).toBe(paid?.timeXpToday);
		expect((await flush(here, B))?.autoSeedXpToday ?? 0).toBe(0);
	});

	test("nothing once half the slots play", async () => {
		const here = await createSimServer(app);
		await join(here, A, true, here.now() - 560);
		await live(here, 13, [A]);
		await ask(here, A);
		expect((await flush(here, A))?.autoSeedXpToday).toBe(0);
	});
});
