// Mines, Plinko and Slide over HTTP (#6313): hidden while their flag is off, a
// repeated request takes and pays the coins once, and no answer or download says
// where the mines of an open round are.
import { beforeEach, describe, expect, test } from "bun:test";

import type { MinesView, PlinkoView, SlideView } from "@hype/contracts/solo";
import { SOLO_GAMES, type SoloGame } from "@hype/contracts/solo-rules";
import { CasinoSoloRoundModel, LedgerEntryModel, mongoose } from "@hype/db";

import { buildTestClient, errorCode } from "../services/casino/test-app";
import {
	clearCollections,
	makeUser,
	profileOf,
	setupTestDb,
	type TestUser,
	testDbUrl,
} from "../services/casino/test-helpers";

process.env.DATABASE_URL = testDbUrl("routes_solo");
process.env.JOBS_ENABLED = "false";
const { casinoMinesRoutes, casinoPlinkoRoutes, casinoSlideRoutes } =
	await import("./casino-solo");
const { setFlag } = await import("../services/core/flags");
const { minesLayout } = await import("../services/casino/solo-fair");
const { buildAccountExport } = await import(
	"../services/core/account-data/export"
);
const { accountPlans } = await import("../services/core/account-data/policy");
const { arcadeOverview } = await import("../services/arcade/overview");
const { get, post } = await buildTestClient("/api/casino", (app) => {
	app.route("/api/casino/mines", casinoMinesRoutes);
	app.route("/api/casino/plinko", casinoPlinkoRoutes);
	app.route("/api/casino/slide", casinoSlideRoutes);
});

const setGame = (game: SoloGame, on: boolean) =>
	setFlag(game, on, new mongoose.Types.ObjectId());

setupTestDb("routes_solo");
beforeEach(async () => {
	await clearCollections();
	for (const game of SOLO_GAMES) {
		// biome-ignore lint/performance/noAwaitInLoops: one switch after the other
		await setGame(game, true);
	}
});

const coinsOf = async (user: TestUser) =>
	(await profileOf(user.id))?.luckycoins;

const CHOICE = {
	mines: { mines: 3 },
	plinko: { risk: "low" },
	slide: { target: 200 },
} as const satisfies Record<SoloGame, object>;

async function nextRound(game: SoloGame, user: TestUser): Promise<number> {
	const view = (await (await get(`/${game}`, user.id)).json()) as SlideView;
	return view.next?.number ?? 0;
}

const betBody = async (game: SoloGame, user: TestUser) => ({
	...CHOICE[game],
	coins: 10,
	round: await nextRound(game, user),
	table: "scrap",
});

/** The first mine and the first gem of a round, read from the database. */
async function secretsOf(round: number) {
	const row = await CasinoSoloRoundModel.findOne({
		game: "mines",
		number: round,
	})
		.select("+result +serverSeed")
		.orFail()
		.lean<{ result: string; serverSeed: string }>();
	const layout = minesLayout(row.result, 3);
	const gem = [0, 1, 2, 3].find((tile) => !layout.includes(tile)) ?? -1;
	return { ...row, gem };
}

describe("the flags", () => {
	test("while one is off its game has no page and takes no bet", async () => {
		const user = await makeUser({ luckycoins: 100 });
		for (const game of SOLO_GAMES) {
			// biome-ignore lint/performance/noAwaitInLoops: one game after the other
			const body = await betBody(game, user);
			await setGame(game, false);
			const pages = await Promise.all(
				["", "/history", "/mine", "/verify?number=1"].map((path) =>
					get(`/${game}${path}`, user.id)
				)
			);
			expect(pages.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
			expect((await post(`/${game}/bets`, user.id, body)).status).toBe(404);
		}
		expect(await coinsOf(user)).toBe(100);
	});

	test("an open round of Mines can still be played on and cashed out", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const body = await betBody("mines", user);
		await post("/mines/bets", user.id, body);
		await setGame("mines", false);
		const { gem } = await secretsOf(body.round);
		const { round } = body;
		const opened = await post("/mines/reveal", user.id, { round, tile: gem });
		expect(opened.status).toBe(200);
		const out = await post("/mines/cash-out", user.id, { round });
		expect(out.status).toBe(200);
		const view = (await out.json()) as MinesView;
		expect(view.open).toBeNull();
		expect(await coinsOf(user)).toBe(90 + (view.last[0]?.payout ?? 0));
	});
});

describe("a bet", () => {
	test("sent again with its key takes and pays the coins once", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const body = await betBody("plinko", user);
		const key = crypto.randomUUID();
		await Promise.all(
			[1, 2, 3].map(() => post("/plinko/bets", user.id, body, key))
		);
		const again = await post("/plinko/bets", user.id, body, key);
		const view = (await again.json()) as PlinkoView;
		expect(view.last).toHaveLength(1);
		expect(await coinsOf(user)).toBe(90 + (view.last[0]?.payout ?? 0));
		expect(
			await LedgerEntryModel.countDocuments({ reason: "casino.plinko.stake" })
		).toBe(1);
	});

	test("on a round that is gone, or over the limit, says why", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const body = await betBody("slide", user);
		await post("/slide/bets", user.id, body);
		const old = await post("/slide/bets", user.id, body);
		expect([old.status, await errorCode(old)]).toEqual([409, "CLOSED"]);
		const much = await post("/slide/bets", user.id, {
			...(await betBody("slide", user)),
			coins: 51,
		});
		expect([much.status, await errorCode(much)]).toEqual([400, "BET_LIMIT"]);
	});

	test("cannot carry a result, a payout or another currency", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const body = await betBody("slide", user);
		for (const extra of [
			{ result: 10_000 },
			{ payout: 1000 },
			{ currency: "credits" },
			{ target: 100 },
			{ target: 10_001 },
			{ coins: 0 },
			{ coins: 2.5 },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other
			const res = await post("/slide/bets", user.id, { ...body, ...extra });
			expect(res.status).toBe(400);
		}
		expect(await coinsOf(user)).toBe(100);
	});
});

describe("the mines of an open round", () => {
	test("are in no answer and not in the player's data", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const body = await betBody("mines", user);
		const bet = await post("/mines/bets", user.id, body);
		const { gem, result, serverSeed } = await secretsOf(body.round);
		const opened = await post("/mines/reveal", user.id, {
			round: body.round,
			tile: gem,
		});
		const early = await get(`/mines/verify?number=${body.round}`, user.id);
		expect(early.status).toBe(404);
		const file = await buildAccountExport(
			{
				createdAt: null,
				name: user.name,
				role: "user",
				steamId: user.steamId,
				userId: user.id,
			},
			accountPlans().filter(
				({ collection }) => collection === "casino_solo_rounds"
			)
		);
		// The open round and the next one.
		expect(file.collections.casino_solo_rounds?.count).toBe(2);
		const sent = [
			await bet.text(),
			await opened.text(),
			await early.text(),
			await (await get("/mines", user.id)).text(),
			JSON.stringify(file),
		].join("\n");
		expect(sent).toContain('"layout":null');
		expect(sent).not.toContain(serverSeed);
		expect(sent).not.toContain(result);
	});

	test("are there for everybody to check once it is over", async () => {
		const user = await makeUser({ luckycoins: 100 });
		const body = await betBody("mines", user);
		await post("/mines/bets", user.id, body);
		await post("/mines/cash-out", user.id, { round: body.round });
		const res = await get(`/mines/verify?number=${body.round}`);
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ matches: true, mines: 3 });
	});
});

test("the arcade page shows the own open round and the best pays", async () => {
	const user = await makeUser({ luckycoins: 100 });
	await post("/mines/bets", user.id, await betBody("mines", user));
	await post("/plinko/bets", user.id, await betBody("plinko", user));
	const { last } = (await (await get("/plinko", user.id)).json()) as PlinkoView;
	const seen = await arcadeOverview({ id: user.id, minor: false });
	expect(seen.mines).toEqual({ mine: 10 });
	expect(seen.plinko).toEqual({ best: last[0]?.multiplier ?? null });
	expect(seen.slide).toEqual({ best: null });
	expect((await arcadeOverview(null)).mines).toEqual({ mine: null });
	const young = await arcadeOverview({ id: user.id, minor: true });
	expect([young.mines, young.plinko, young.slide]).toEqual([null, null, null]);
});
