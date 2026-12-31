// An EXP pack gives exactly the XP on its label (#2050): career XP, season XP,
// the ledger row and the message are that amount for every pack in the store,
// in game and on the website, with every boost on and the most rebirths. XP
// from play keeps all its boosts.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_exp_exact?replicaSet=rs0 bun test src/services/game/store/exp-pack-exact.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { expPackMessage } from "@hype/contracts/exp-pack";
import {
	REBIRTH_BADGES,
	REBIRTH_RULES,
	rebirthBoost,
} from "@hype/contracts/rebirth";
import {
	ProfileModel,
	SeasonPlayerModel,
	XpDayModel,
	XpEntryModel,
} from "@hype/db";
import type { StoreUseResult } from "@hype/game-contract";

import type { App } from "../../../app";
import { applyItem } from "../../inventory";
import { registerXpBoostProvider } from "../core/rewards";
import { clearBoostCache } from "../economy/boosts";
import { setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import {
	A,
	give,
	join,
	only,
	owned,
	profileOf,
	resetStore,
	STORE_MODELS,
	seedItems,
} from "./test-kit";

/** Every pack in the store: Small, Medium, Large, Super and MEGA. */
const PACKS = [200_000, 400_000, 1_000_000, 2_000_000, 4_000_000];
/** On top of the real boosts, for every XP reason: a boost added later. */
const LATER_BOOST = 7;
const REBIRTHS = Math.max(...REBIRTH_BADGES);
const DAY = 86_400_000;

let app: App;
let removeBoost: (() => void) | undefined;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([...STORE_MODELS], { rewardPlugins: true });
	removeBoost = registerXpBoostProvider(() => LATER_BOOST);
}, 120_000);

// Other files of this process give XP too.
afterAll(() => removeBoost?.());

beforeEach(async () => {
	await resetStore();
	clearBoostCache();
});

/** Player A on a server, with Titan+, the most rebirths and `copies` packs. */
async function boostedPlayer(xp: number, copies: number) {
	const sim = await createSimServer(app);
	const userId = await join(sim, A, 0, sim.now() - 60);
	if (!userId) {
		throw new Error("the player did not join");
	}
	await ProfileModel.updateOne(
		{ steamId: A },
		{
			$set: {
				plusUntil: new Date(Date.now() + DAY),
				rebirth: { at: new Date(), count: REBIRTHS, spentXp: 0 },
				score: 0,
			},
		}
	);
	const ids = await seedItems([
		{ function: `Item_EXPPack${xp}`, legacyId: 2520, name: "EXP Pack" },
	]);
	const itemId = ids.get(2520);
	return { itemId, packs: await give(A, itemId, copies), sim, userId };
}

/** What player A has now: career, season and the day's XP, and the ledger rows. */
async function xpOfA() {
	const profile = await profileOf(A);
	const { userId } = profile ?? {};
	const season = await SeasonPlayerModel.findOne({ userId }).lean();
	const days = await XpDayModel.find({ steamId: A }).lean();
	const rows = await XpEntryModel.find({ userId }).lean();
	return {
		career: profile?.score ?? 0,
		day: days.reduce((sum, row) => sum + row.xp, 0),
		ledger: rows.map((row) => row.delta),
		season: season?.xp ?? 0,
	};
}

const exactly = (xp: number, packs: number) => ({
	career: xp * packs,
	day: xp * packs,
	ledger: new Array(packs).fill(xp),
	season: xp * packs,
});

test("the player of these tests has the highest rebirth boost", () => {
	expect(rebirthBoost(REBIRTHS)).toBe(
		Math.max(...REBIRTH_RULES.map((rule) => rule.boost))
	);
});

describe("an EXP pack gives the XP on its label", () => {
	test.each(PACKS)("%d XP in game, one pack and the next", async (xp) => {
		const { packs, sim } = await boostedPlayer(xp, 2);
		// Further apart than the cooldown, inside the 20 s an action may wait.
		const start = sim.now() - 10;
		const uses = packs.map((inventoryId, i) =>
			sim.emit(
				"store.use",
				A,
				{ inventoryId },
				{ immediate: true, occurredAt: start + i * 6 }
			)
		);
		const { results } = await sim.flush();
		for (const use of uses) {
			const used = only(results, sim, use.seq);
			expect(used.status).toBe("applied");
			const { message, xp: given } = used.result as StoreUseResult;
			expect([given, message]).toEqual([xp, expPackMessage(xp)]);
		}
		expect(await xpOfA()).toEqual(exactly(xp, 2));
	});

	test.each(PACKS)(
		"%d XP on the website, one pack and the next",
		async (xp) => {
			const { itemId, packs, userId } = await boostedPlayer(xp, 2);
			for (const id of packs) {
				// biome-ignore lint/performance/noAwaitInLoops: one use after the other
				const { message } = await applyItem({ steamId: A, userId }, id);
				expect(message).toBe(expPackMessage(xp));
			}
			expect(await owned(A, itemId)).toBe(0);
			expect(await xpOfA()).toEqual(exactly(xp, 2));
		}
	);
});

test("XP from play is still boosted, right after a pack", async () => {
	const [xp = 0] = PACKS;
	const { packs, sim } = await boostedPlayer(xp, 1);
	sim.emit("store.use", A, { inventoryId: packs[0] }, { immediate: true });
	await sim.flush();
	expect(await xpOfA()).toEqual(exactly(xp, 1));

	const killXp = 30;
	sim.counter(A, "xp:kill", killXp * 1000);
	sim.flushCounters(A);
	await sim.flush();
	const after = await xpOfA();
	const season = after.season - xp;
	expect(season).toBeGreaterThanOrEqual(killXp * LATER_BOOST);
	expect(after.career - xp).toBeGreaterThanOrEqual(
		season * rebirthBoost(REBIRTHS)
	);
});
