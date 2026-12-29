// Pet eggs found while playing (#2001): a chance for every ten minutes of
// active play and none for AFK time, at most three eggs a UTC day from all
// sources, the luck of a worn pet, and nothing from a server that is not ours.
//
// Run: bun test src/services/game/economy/egg-drops.test.ts
import { describe, expect, test } from "bun:test";
import {
	EGG_PLAY_MINUTES,
	PET_EGGS_PER_DAY,
} from "@hype/contracts/pets/egg-drops";
import { type PetEggKey, petEggFunction } from "@hype/contracts/pets/eggs";
import {
	GamePlayerStateModel,
	InventoryItemModel,
	mongoose,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { ITEMS_EGG_FOUND_NOTICE } from "@hype/game-contract";

import { releasePetItems } from "../../inventory/pet-items";
import { playerStateOf } from "../core/player-state";
import type { EventCtx } from "../core/registry";
import { grantRewards } from "../core/rewards";
import type { SimServer } from "../testing/sim";
import {
	A,
	B,
	joined,
	serverCtx,
	setupEconomyTests,
	simServer,
} from "./economy.fixtures";
import { countEggPlay, dropEggs, type EggDraws } from "./egg-drops";
import {
	accrualOf,
	onePerk,
	playedAt,
	playerOf,
	wearPet,
} from "./pet.fixtures";

setupEconomyTests();

const nothing = () => undefined;

/** Every roll finds this egg. */
const always = (key: PetEggKey = "rare"): EggDraws => ({
	pick: () => key,
	roll: () => 0,
});
const never: EggDraws = { pick: () => "rare", roll: () => 1 };

interface Noted {
	audits: Record<string, unknown>[];
	notices: { data: unknown; kind: string; steamId: string }[];
}

/** Run `fn` as the handler of a game event of A; notes what it tells. */
async function asEvent<T>(
	sim: SimServer,
	fn: (ctx: EventCtx) => Promise<T>,
	fields: Partial<EventCtx> = {}
): Promise<Noted & { result: T }> {
	const { userId } = await playerOf(A);
	const server = await serverCtx(sim);
	const noted: Noted = { audits: [], notices: [] };
	const result = await withTransaction((session) => {
		const base = {
			afterCommit: nothing,
			audit: (extra: Record<string, unknown>) => noted.audits.push(extra),
			budget: nothing,
			eventId: "test:1",
			gameEventId: new mongoose.Types.ObjectId(),
			hot: nothing,
			install: { firstSeenAt: new Date(), installId: sim.installId },
			notice: (steamId: string, kind: string, data: unknown) =>
				noted.notices.push({ data, kind, steamId }),
			occurredAt: new Date(),
			origin: "game",
			profile: null,
			receivedAt: new Date(),
			server,
			session,
			sessionId: null,
			steamId: A,
			touch: nothing,
			type: "counters.delta",
			userId,
			...fields,
		} as unknown as EventCtx;
		const rewards = {
			grant: (...args: [typeof userId, never, never]) =>
				grantRewards(base, ...args),
		};
		return fn({ ...base, rewards } as unknown as EventCtx);
	});
	return { ...noted, result };
}

/** A server with these players on it, and the eggs in the catalogue. */
async function playing(
	options: Parameters<typeof simServer>[0] = {},
	...steamIds: string[]
) {
	await releasePetItems();
	const sim = await simServer(options);
	await joined(sim, ...(steamIds.length > 0 ? steamIds : [A]));
	return sim;
}

/** The copies of one egg that `steamId` has. */
async function eggsHeld(steamId: string, key: PetEggKey = "rare") {
	const { userId } = await playerOf(steamId);
	const item = await StoreItemModel.findOne({
		function: petEggFunction(key),
	}).lean();
	return InventoryItemModel.countDocuments({ itemId: item?._id, userId });
}

describe("an egg found while playing", () => {
	test("is in the inventory, and the game hears of it", async () => {
		const sim = await playing();
		const { audits, notices, result } = await asEvent(sim, (ctx) =>
			dropEggs(ctx, "legendDefeat", [A], always("mythic"))
		);
		expect(result.map(({ key, steamId }) => [key, steamId])).toEqual([
			["mythic", A],
		]);
		expect(await eggsHeld(A, "mythic")).toBe(1);
		expect(notices).toEqual([
			{
				data: {
					name: "Mythic Pet Egg",
					quality: "Mythic",
					source: "legendDefeat",
				},
				kind: ITEMS_EGG_FOUND_NOTICE,
				steamId: A,
			},
		]);
		expect(audits).toContainEqual({
			petEggs: [{ key: "mythic", source: "legendDefeat", steamId: A }],
		});
	});

	test("comes once for each player, and only with an account", async () => {
		const sim = await playing({}, A, B);
		const { result } = await asEvent(sim, (ctx) =>
			dropEggs(ctx, "mission", [A, B, A, "76561190000000001"], always())
		);
		expect(result.map(({ steamId }) => steamId)).toEqual([A, B]);
		expect(await eggsHeld(A)).toBe(1);
		expect(await eggsHeld(B)).toBe(1);
	});

	test("does not come without luck, or while no egg can drop", async () => {
		const sim = await playing();
		const roll = (draws: EggDraws) =>
			asEvent(sim, (ctx) => dropEggs(ctx, "container", [A], draws));
		expect((await roll(never)).result).toEqual([]);
		await StoreItemModel.updateMany({}, { $set: { retiredAt: new Date() } });
		expect((await roll(always())).result).toEqual([]);
		expect((await accrualOf(A)).petEggs).toBeUndefined();
	});

	test("comes only from a server of ours where play pays", async () => {
		const servers = [
			{ trust: "community" },
			{ tags: ["idle"] },
			{ tags: ["sandbox"] },
		] as const;
		for (const { tags, trust } of servers as readonly {
			tags?: readonly string[];
			trust?: "community";
		}[]) {
			// biome-ignore lint/performance/noAwaitInLoops: one server after the other
			const sim = await playing({ tags: [...(tags ?? [])], trust });
			const { result } = await asEvent(sim, (ctx) =>
				dropEggs(ctx, "container", [A], always())
			);
			expect(result).toEqual([]);
		}
		expect(await eggsHeld(A)).toBe(0);
	});
});

describe("the daily limit", () => {
	test("counts the eggs of all sources, and starts again at 00:00 UTC", async () => {
		const sim = await playing();
		const noon = new Date("2026-12-26T12:00:00Z");
		const find = async (source: "container" | "mission", receivedAt: Date) => {
			const { result } = await asEvent(
				sim,
				(ctx) => dropEggs(ctx, source, [A], always()),
				{ receivedAt }
			);
			return result.length;
		};
		for (let at = 0; at < PET_EGGS_PER_DAY; at += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one egg after the other
			expect(await find(at % 2 ? "mission" : "container", noon)).toBe(1);
		}
		expect(await find("container", noon)).toBe(0);
		expect(await find("mission", new Date("2026-12-26T23:59:59Z"))).toBe(0);
		expect(await eggsHeld(A)).toBe(PET_EGGS_PER_DAY);
		expect(await find("mission", new Date("2026-12-27T00:00:00Z"))).toBe(1);
		expect(await eggsHeld(A)).toBe(PET_EGGS_PER_DAY + 1);
	});
});

describe("drop luck", () => {
	/** The first roll misses; the luck of the pet and the second roll hit. */
	const secondTime = (): EggDraws => {
		const rolls = [1, 0, 0];
		return { pick: () => "rare", roll: () => rolls.shift() ?? 1 };
	};

	test("of a worn pet gives a second roll", async () => {
		const sim = await playing();
		const find = async () => {
			const { result } = await asEvent(sim, (ctx) =>
				dropEggs(ctx, "container", [A], secondTime())
			);
			return result.length;
		};
		expect(await find()).toBe(0);
		await wearPet(A, { food: 80, genes: onePerk("luck") });
		await playedAt(A, new Date());
		expect(await find()).toBe(1);
	});
});

describe("play time", () => {
	const now = new Date("2026-12-26T12:00:00Z");
	const minutes = (count: number) => count * 60;

	/** A playtime report of A that ends at `to`, `seconds` long. */
	const report = async (
		sim: SimServer,
		to: Date,
		seconds: number,
		{ afk = 0, draws = always() } = {}
	) => {
		const { result } = await asEvent(
			sim,
			async (ctx) => {
				const state = playerStateOf(ctx);
				const pay = await countEggPlay(
					ctx,
					{
						afk,
						state,
						team: { blu: 0, red: seconds, spectator: 0 },
						total: seconds,
						window: { from: new Date(to.getTime() - seconds * 1000), to },
					},
					draws
				);
				await state.save();
				await pay?.();
				return await InventoryItemModel.countDocuments(
					{},
					{ session: ctx.session }
				);
			},
			{ occurredAt: to, receivedAt: to }
		);
		return result;
	};
	const later = (seconds: number) => new Date(now.getTime() + seconds * 1000);

	test("gives a chance for every ten minutes on a team", async () => {
		const sim = await playing();
		expect(await report(sim, now, minutes(EGG_PLAY_MINUTES - 1))).toBe(0);
		expect(await report(sim, later(60), 60)).toBe(1);
		// The clock starts again.
		expect(await report(sim, later(120), 60)).toBe(1);
		expect((await accrualOf(A)).petEggSec).toBe(60);
	});

	test("AFK gives none, however long", async () => {
		const sim = await playing();
		const long = minutes(EGG_PLAY_MINUTES * 6);
		expect(await report(sim, now, long, { afk: long })).toBe(0);
		expect((await accrualOf(A)).petEggSec).toBeUndefined();
	});

	test("the same minutes in two reports count once", async () => {
		const sim = await playing();
		const most = minutes(EGG_PLAY_MINUTES - 1);
		expect(await report(sim, now, most)).toBe(0);
		expect(await report(sim, now, most)).toBe(0);
		expect((await accrualOf(A)).petEggSec).toBe(most);
	});

	test("a chance that finds nothing is used up", async () => {
		const sim = await playing();
		const full = minutes(EGG_PLAY_MINUTES);
		expect(await report(sim, now, full, { draws: never })).toBe(0);
		const state = await GamePlayerStateModel.countDocuments({
			"accrual.petEggSec": 0,
			steamId: A,
		});
		expect(state).toBe(1);
	});
});
