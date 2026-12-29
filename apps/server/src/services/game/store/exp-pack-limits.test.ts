// EXP packs and the server's hourly limits (#1938): a pack is an owned item
// that is used up, so its XP does not count for `xpOut` and `levelUps`, and
// its levels pay no credits or chests. XP from play stays limited, and a level
// reached by playing still pays. The other bought items that give XP (Piñata,
// Showdown) pay for no level either.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_exp_pack?replicaSet=rs0 bun test src/services/game/store/exp-pack-limits.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { EXP_PACK_NOTE } from "@hype/contracts/exp-pack";
import { PINATA_BADGE_XP, PINATA_FUNCTION } from "@hype/contracts/pinata";
import {
	GameServerBudgetModel,
	InventoryItemModel,
	ProfileModel,
	XpEntryModel,
} from "@hype/db";
import {
	DEFAULT_BUDGETS,
	SHOWDOWN_FUNCTION,
	SHOWDOWN_OPPONENT_LEVEL,
	SHOWDOWN_WIN_XP,
	type StoreUseResult,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { calculateLevel, xpForLevel } from "../../core/level";
import { hourOf } from "../core/budgets";
import { registerXpBoostProvider } from "../core/rewards";
import { clearBoostCache } from "../economy/boosts";
import { seedChests } from "../economy/economy.fixtures";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import {
	A,
	B,
	give,
	join,
	only,
	profileOf,
	resetStore,
	STORE_MODELS,
	seedItems,
} from "./test-kit";

/** The largest pack in the store (MEGA EXP Pack). */
const MEGA_XP = 4_000_000;
/** A boost on packs: it must never count (#2050). */
const BOOST = 100;
const HOUR = 3_600_000;
const LIMITS = DEFAULT_BUDGETS.official;
/** One below each limit: nothing that counts fits any more. */
const ALMOST_FULL = {
	creditsOutCents: LIMITS.creditsOutCents - 1,
	itemsOut: LIMITS.itemsOut - 1,
	levelUps: LIMITS.levelUps - 1,
	xpOut: LIMITS.xpOut - 1,
};

let app: App;
let removeBoost: (() => void) | undefined;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([...STORE_MODELS], { rewardPlugins: true });
	removeBoost = registerXpBoostProvider(({ reason }) =>
		reason === "expPack" ? BOOST : 1
	);
}, 120_000);

// Other files of this process give XP too.
afterAll(() => removeBoost?.());

beforeEach(async () => {
	await resetStore();
	clearBoostCache();
});

/** An official server with player A, whose hour (and the next) is almost full. */
async function almostFull(): Promise<SimServer> {
	const sim = await createSimServer(app);
	await join(sim, A);
	const hour = hourOf(new Date()).getTime();
	await GameServerBudgetModel.deleteMany({ serverId: sim.serverId });
	await GameServerBudgetModel.insertMany(
		[hour, hour + HOUR].map((at) => ({
			...ALMOST_FULL,
			hour: new Date(at),
			serverId: sim.serverId,
		}))
	);
	return sim;
}

const usageOf = (sim: SimServer) =>
	GameServerBudgetModel.findOne({
		hour: hourOf(new Date()),
		serverId: sim.serverId,
	}).lean();

/** Player A gets MEGA EXP Packs; their inventory ids. */
async function givePacks(copies: number) {
	const ids = await seedItems([
		{
			function: `Item_EXPPack${MEGA_XP}`,
			legacyId: 2524,
			name: "MEGA EXP Pack",
			quality: "Legendary",
		},
	]);
	return await give(A, ids.get(2524), copies);
}

type Responses = Awaited<ReturnType<SimServer["flush"]>>["responses"];
const kindsOf = (responses: Responses) =>
	responses.flatMap((r) => (r.body?.notices ?? []).map((n) => n.kind));

/** Player A is 1 XP short of the level after the one they have. */
async function almostNextLevel(): Promise<number> {
	const next = calculateLevel((await profileOf(A))?.score ?? 0) + 1;
	const score = xpForLevel(next) - 1;
	await ProfileModel.updateOne({ steamId: A }, { $set: { score } });
	return next;
}

const levelOfA = async () => calculateLevel((await profileOf(A))?.score ?? 0);

describe("EXP packs and the hourly limits", () => {
	test("the largest pack is used while the hour is almost full", async () => {
		await seedChests();
		const sim = await almostFull();
		const [pack] = await givePacks(1);
		const row = sim.emit(
			"store.use",
			A,
			{ inventoryId: pack },
			{ immediate: true }
		);
		const { responses, results } = await sim.flush();
		const used = only(results, sim, row.seq);
		expect(used.status).toBe("applied");
		expect((used.result as StoreUseResult).message).toEndWith(EXP_PACK_NOTE);

		const { xp } = used.result as StoreUseResult;
		expect(xp).toBe(MEGA_XP);
		const profile = await profileOf(A);
		expect(profile?.score).toBe(xp);
		// More levels than the hour has room for.
		expect(calculateLevel(xp) - calculateLevel(0)).toBeGreaterThan(
			LIMITS.levelUps - ALMOST_FULL.levelUps
		);

		// The pack is gone, and its levels paid no credits and no chests.
		expect(profile?.credits).toBe(0);
		expect(
			await InventoryItemModel.countDocuments({ userId: profile?.userId })
		).toBe(0);
		const kinds = kindsOf(responses);
		expect(kinds).toContain("economy.levelUp");
		expect(kinds).not.toContain("economy.levelReward");
		expect(await usageOf(sim)).toMatchObject(ALMOST_FULL);
	});

	test("XP from play is still limited in the same hour", async () => {
		const sim = await almostFull();
		sim.counter(A, "xp:kill", 30_000);
		sim.flushCounters(A);
		const row = sim.outbox.at(-1);
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(row?.seq ?? 0))).toMatchObject({
			code: "BUDGET_HELD",
			status: "rejected",
		});
		expect((await profileOf(A))?.score ?? 0).toBe(0);
	});

	test("a level from play right after a pack still pays, once", async () => {
		await seedChests();
		const sim = await createSimServer(app);
		await join(sim, A);
		const [pack] = await givePacks(1);
		sim.emit("store.use", A, { inventoryId: pack }, { immediate: true });
		await sim.flush();
		expect((await profileOf(A))?.credits).toBe(0);

		const next = await almostNextLevel();
		sim.counter(A, "xp:kill", 30_000);
		sim.flushCounters(A);
		// The answer is lost and the server sends the same event again.
		const first = await sim.flush({ dropResponse: true });
		const rewards = kindsOf(first.responses).filter(
			(kind) => kind === "economy.levelReward"
		);
		expect(rewards).toHaveLength(1);
		expect(await levelOfA()).toBe(next);
		const credits = (await profileOf(A))?.credits ?? 0;
		expect(credits).toBeGreaterThan(0);
		await sim.flush();
		expect((await profileOf(A))?.credits).toBe(credits);
	});

	test("a retry never uses a second pack or gives the XP twice", async () => {
		await seedChests();
		const sim = await createSimServer(app);
		await join(sim, A);
		const [pack, spare] = await givePacks(2);
		const row = sim.emit(
			"store.use",
			A,
			{ inventoryId: pack },
			{ immediate: true }
		);
		await sim.flush({ dropResponse: true });
		const profile = await profileOf(A);
		expect(profile?.score).toBe(MEGA_XP);

		const again = await sim.flush({ duplicate: true });
		expect(only(again.results, sim, row.seq).status).toBe("duplicate");
		// A second press on the pack that is gone.
		const press = sim.emit(
			"store.use",
			A,
			{ inventoryId: pack },
			{ immediate: true }
		);
		const { results } = await sim.flush();
		expect(only(results, sim, press.seq).status).toBe("rejected");

		const after = await profileOf(A);
		expect(after?.score).toBe(profile?.score as number);
		expect(after?.credits).toBe(0);
		const left = await InventoryItemModel.find({
			userId: profile?.userId,
		}).lean();
		expect(left.map((one) => String(one._id))).toEqual([String(spare)]);
		expect(await XpEntryModel.countDocuments({ userId: profile?.userId })).toBe(
			1
		);
	});
});

describe("the other bought items that give XP", () => {
	/** A and B on one server; A owns one copy of `fn` and used it. */
	async function useOne(fn: string, legacyId: number) {
		await seedChests();
		const ids = await seedItems([
			{ function: fn, legacyId, type: "Consumable" },
		]);
		const sim = await createSimServer(app);
		sim.connect(A);
		sim.connect(B);
		await sim.heartbeat();
		await sim.flush();
		await ProfileModel.updateMany(
			{},
			{ $set: { score: xpForLevel(SHOWDOWN_OPPONENT_LEVEL) } }
		);
		await give(A, ids.get(legacyId));
		const next = await almostNextLevel();
		const row = sim.emit(
			"store.consume",
			A,
			{ itemRef: String(legacyId), slot: 1 },
			{ immediate: true }
		);
		const { results } = await sim.flush();
		expect(only(results, sim, row.seq).status).toBe("applied");
		return { consumeEventId: sim.eventId(row.seq), next, sim };
	}

	/** The next flush brings A to `next` or higher, and no level pays. */
	async function levelPaysNothing(sim: SimServer, next: number, seq: number) {
		const { responses, results } = await sim.flush();
		expect(only(results, sim, seq).status).toBe("applied");
		expect(await levelOfA()).toBeGreaterThanOrEqual(next);
		expect(kindsOf(responses)).toContain("economy.levelUp");
		expect(kindsOf(responses)).not.toContain("economy.levelReward");
		const profile = await profileOf(A);
		expect(profile?.credits).toBe(0);
		expect(
			await InventoryItemModel.countDocuments({ userId: profile?.userId })
		).toBe(0);
	}

	test("a level reached with a Piñata badge pays nothing", async () => {
		const { next, sim } = await useOne(PINATA_FUNCTION, 4001);
		const row = sim.emit("economy.loot", A, {
			kind: "xpBadge",
			source: "pinata",
		});
		await levelPaysNothing(sim, next, row.seq);
		expect((await profileOf(A))?.score).toBe(
			xpForLevel(next) - 1 + PINATA_BADGE_XP
		);
	});

	test("a level reached with a Showdown win pays nothing", async () => {
		const { consumeEventId, next, sim } = await useOne(SHOWDOWN_FUNCTION, 4995);
		const row = sim.emit("store.showdown.win", A, {
			consumeEventId,
			loserSteamId: B,
			seconds: 30,
		});
		await levelPaysNothing(sim, next, row.seq);
		expect((await profileOf(A))?.score).toBe(
			xpForLevel(next) - 1 + SHOWDOWN_WIN_XP
		);
	});
});
