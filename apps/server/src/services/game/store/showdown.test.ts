// `store.showdown.win` (#274): a consumed Showdown pays its winner once, and the
// limits against farming leave a win without XP but tell the player why.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { randomUUID } from "node:crypto";

import { GameEventModel, ProfileModel } from "@hype/db";
import {
	SHOWDOWN_FUNCTION,
	SHOWDOWN_LOSSES_MAX,
	SHOWDOWN_OPPONENT_LEVEL,
	SHOWDOWN_WIN_XP,
	SHOWDOWN_WINS_MAX,
	type StoreShowdownWinResult,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { xpForLevel } from "../../core/level";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import {
	A,
	B,
	give,
	only,
	owned,
	profileOf,
	resetStore,
	STORE_MODELS,
	seedItems,
} from "./test-kit";

const C = "76561198000000002";
const SHOWDOWN = 4995;
const OTHER = 4994;
const SCORE = xpForLevel(SHOWDOWN_OPPONENT_LEVEL);

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([...STORE_MODELS]);
}, 120_000);

beforeEach(resetStore);

/** Players on one server, all at the level that counts, A with `copies` Showdowns. */
async function setup(copies = 1, players = [A, B]) {
	const ids = await seedItems([
		{ function: SHOWDOWN_FUNCTION, legacyId: SHOWDOWN, type: "Consumable" },
		{ function: "Item_Nuke", legacyId: OTHER, type: "Consumable" },
	]);
	const sim = await createSimServer(app);
	for (const steamId of players) {
		sim.connect(steamId);
	}
	// More than 2 sessions need a heartbeat to corroborate presence (§5.4).
	await sim.heartbeat();
	await sim.flush();
	await ProfileModel.updateMany({}, { $set: { score: SCORE } });
	await give(A, ids.get(SHOWDOWN), copies);
	return { ids, sim };
}

/** A uses one copy; the event id of the consume. */
async function start(sim: SimServer, legacyId = SHOWDOWN): Promise<string> {
	const row = sim.emit(
		"store.consume",
		A,
		{ itemRef: String(legacyId), slot: 1 },
		{ immediate: true }
	);
	const { results } = await sim.flush();
	expect(only(results, sim, row.seq).status).toBe("applied");
	return sim.eventId(row.seq);
}

async function win(
	sim: SimServer,
	consumeEventId: string,
	winner = A,
	loserSteamId = B
) {
	const row = sim.emit("store.showdown.win", winner, {
		consumeEventId,
		loserSteamId,
		seconds: 30,
	});
	const { results } = await sim.flush();
	const out = only(results, sim, row.seq);
	return { ...out, result: out.result as StoreShowdownWinResult | undefined };
}

const scoreOf = async (steamId: string) => (await profileOf(steamId))?.score;

/** `n` rewarded wins of the last hour, on another server. */
async function pastWins(n: number, who: { loser?: string; winner?: string }) {
	const at = new Date(Date.now() - 3_600_000);
	const installId = randomUUID();
	const stranger = (i: number) => String(76_561_198_000_100_000n + BigInt(i));
	await GameEventModel.collection.insertMany(
		Array.from({ length: n }, (_, i) => ({
			class: "value",
			eventId: `${installId}:${i + 1}`,
			installId,
			occurredAt: at,
			payload: { loserSteamId: who.loser ?? stranger(i) },
			receivedAt: at,
			result: { message: "", rewarded: true, xp: SHOWDOWN_WIN_XP },
			seq: i + 1,
			status: "applied",
			steamId: who.winner ?? stranger(i),
			type: "store.showdown.win",
		}))
	);
}

describe("store.showdown.win (#274)", () => {
	test("pays the winner once per consumed item", async () => {
		const { ids, sim } = await setup();
		const consumeEventId = await start(sim);
		expect(await owned(A, ids.get(SHOWDOWN))).toBe(0);
		const first = await win(sim, consumeEventId);
		expect(first.status).toBe("applied");
		expect(first.result?.rewarded).toBe(true);
		expect(first.result?.xp).toBe(SHOWDOWN_WIN_XP);
		expect(first.result?.message).toContain("5,000 XP");
		expect(await scoreOf(A)).toBe(SCORE + SHOWDOWN_WIN_XP);
		expect((await win(sim, consumeEventId)).code).toBe("SHOWDOWN_CLAIMED");
		expect((await win(sim, consumeEventId, B, A)).code).toBe(
			"SHOWDOWN_CLAIMED"
		);
		expect(await scoreOf(A)).toBe(SCORE + SHOWDOWN_WIN_XP);
		expect(await scoreOf(B)).toBe(SCORE);
	});

	test("the challenged player can win it too", async () => {
		const { sim } = await setup();
		const out = await win(sim, await start(sim), B, A);
		expect(out.result?.rewarded).toBe(true);
		expect(await scoreOf(B)).toBe(SCORE + SHOWDOWN_WIN_XP);
		expect(await scoreOf(A)).toBe(SCORE);
	});

	test("needs a Showdown of one of the two that was not refunded", async () => {
		const { ids, sim } = await setup(2, [A, B, C]);
		await give(A, ids.get(OTHER));
		const nuke = await start(sim, OTHER);
		expect((await win(sim, nuke)).code).toBe("SHOWDOWN_NOT_FOUND");
		const consumeEventId = await start(sim);
		expect((await win(sim, consumeEventId, B, C)).code).toBe(
			"SHOWDOWN_NOT_FOUND"
		);
		expect((await win(sim, consumeEventId, A, A)).code).toBe(
			"SHOWDOWN_NOT_FOUND"
		);
		expect(await owned(A, ids.get(SHOWDOWN))).toBe(1);
		sim.emit("store.consume.undelivered", A, { consumeEventId });
		await sim.flush();
		expect(await owned(A, ids.get(SHOWDOWN))).toBe(2);
		expect((await win(sim, consumeEventId)).code).toBe("SHOWDOWN_NOT_FOUND");

		const old = await start(sim);
		await GameEventModel.updateOne(
			{ installId: sim.installId, seq: Number(old.split(":")[1]) },
			{ $set: { appliedAt: new Date(Date.now() - 310_000) } }
		);
		expect((await win(sim, old)).code).toBe("SHOWDOWN_EXPIRED");
		expect(await scoreOf(A)).toBe(SCORE);
	});

	test("a Showdown that was won is not refunded", async () => {
		const { ids, sim } = await setup();
		const consumeEventId = await start(sim);
		expect((await win(sim, consumeEventId, B, A)).status).toBe("applied");
		const back = sim.emit("store.consume.undelivered", A, { consumeEventId });
		const { results } = await sim.flush();
		expect(only(results, sim, back.seq).code).toBe("NOT_REFUNDABLE");
		expect(await owned(A, ids.get(SHOWDOWN))).toBe(0);
	});

	test("a win and a refund in one batch: only one goes through", async () => {
		const { ids, sim } = await setup();
		const consumeEventId = await start(sim);
		const won = sim.emit("store.showdown.win", B, {
			consumeEventId,
			loserSteamId: A,
			seconds: 30,
		});
		const back = sim.emit("store.consume.undelivered", A, { consumeEventId });
		const { results } = await sim.flush();
		const paid = only(results, sim, won.seq).status === "applied";
		const refunded = only(results, sim, back.seq).status === "applied";
		expect(paid).not.toBe(refunded);
		expect(await owned(A, ids.get(SHOWDOWN))).toBe(refunded ? 1 : 0);
		expect(await scoreOf(B)).toBe(SCORE + (paid ? SHOWDOWN_WIN_XP : 0));
	});

	test("the same two players get XP once in 24 hours, whoever wins", async () => {
		const { sim } = await setup(2);
		expect((await win(sim, await start(sim))).result?.rewarded).toBe(true);
		const again = await win(sim, await start(sim), B, A);
		expect(again.status).toBe("applied");
		expect(again.result).toMatchObject({ rewarded: false, xp: 0 });
		expect(again.result?.message).toContain("you two already had");
		expect(await scoreOf(B)).toBe(SCORE);
	});

	test("a winner's and a loser's daily limits", async () => {
		const { sim } = await setup(2, [A, B, C]);
		const first = await start(sim);
		await pastWins(SHOWDOWN_WINS_MAX, { winner: A });
		const tooMany = await win(sim, first);
		expect(tooMany.result?.rewarded).toBe(false);
		expect(tooMany.result?.message).toContain("you already got XP for");

		// Only the seeded wins: A's next event chains on the win above.
		await GameEventModel.deleteMany({
			installId: { $ne: sim.installId },
			type: "store.showdown.win",
		});
		await pastWins(SHOWDOWN_LOSSES_MAX, { loser: C });
		const farmed = await win(sim, await start(sim), A, C);
		expect(farmed.result?.rewarded).toBe(false);
		expect(farmed.result?.message).toContain("your opponent already lost");
		expect(await scoreOf(A)).toBe(SCORE);
	});

	test("a new account or the winner's own account pays nothing", async () => {
		const { sim } = await setup(2);
		await ProfileModel.updateOne({ steamId: B }, { $set: { score: 0 } });
		const fresh = await win(sim, await start(sim));
		expect(fresh.result?.rewarded).toBe(false);
		expect(fresh.result?.message).toContain("below level");
		expect(await scoreOf(A)).toBe(SCORE);
	});
});
