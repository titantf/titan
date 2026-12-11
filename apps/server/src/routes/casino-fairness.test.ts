// Provably-fair secrecy over HTTP: the server seed of a coinflip, giveaway or
// lottery must stay hidden on every read path while the round is open (else
// players can predict the outcome) and be revealed — and verify — once the
// round has ended.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	CoinflipModel,
	GiveawayEntryModel,
	GiveawayModel,
	LotteryModel,
} from "@hype/db";
import { hashSeed, rollInt, verifySeed } from "@hype/db/lib/fair";

import { buildTestClient } from "../services/casino/test-app";
import {
	clearCollections,
	makeStakeItems,
	makeUser,
	setupTestDb,
	testDbUrl,
} from "../services/casino/test-helpers";

process.env.DATABASE_URL = testDbUrl("routes_fairness");
process.env.JOBS_ENABLED = "false";
const { casinoRoutes } = await import("./casino");
const { coinflipRoutes } = await import("./coinflip");
const { coinflipHash } = await import("../services/coinflip/fair");
const { drawExpiredGiveaways } = await import("../services/casino/giveaway");
const { drawDueLotteries, ensureOpenLottery, lotteryWinningIndex } =
	await import("../services/casino/lottery");
const { get, post } = await buildTestClient("/api", (app) => {
	app.route("/api/coinflip", coinflipRoutes);
	app.route("/api/casino", casinoRoutes);
});

setupTestDb("routes_fairness");
beforeEach(clearCollections);

/** GET as text + parsed JSON, so a test can also scan the raw body. */
async function read<T = Record<string, unknown>>(
	path: string,
	user?: string
): Promise<{ body: T; raw: string; status: number }> {
	const res = await get(path, user);
	const raw = await res.text();
	return { body: (raw ? JSON.parse(raw) : null) as T, raw, status: res.status };
}

describe("coinflip seeds", () => {
	test("hidden while open (detail, lobby, verify → 404); revealed and valid after the join", async () => {
		const host = await makeUser();
		const created = await post("/coinflip/coinflips", host.id, {
			items: await makeStakeItems(host, [500]),
			side: 1,
		});
		expect(created.status).toBe(201);
		const { number } = (await created.json()) as { number: number };
		const stored = await CoinflipModel.findOne({ number })
			.select("+serverSeed +win")
			.lean();
		if (!stored) {
			throw new Error("coinflip missing");
		}
		const seed = stored.serverSeed as string;
		expect(seed.length).toBeGreaterThan(0);

		for (const viewer of [undefined, host.id]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential reads
			const open = await read(`/coinflip/coinflips/${number}`, viewer);
			expect(open.status).toBe(200);
			expect(open.body.serverSeed).toBeNull();
			expect(open.body.winningSide).toBeNull();
			expect(open.body.hash).toBe(stored.hash);
			expect(open.raw).not.toContain(seed);
			expect(open.raw).not.toContain('"win"');
		}
		const lobby = await read("/coinflip/coinflips");
		expect(lobby.raw).toContain(stored.hash);
		expect(lobby.raw).not.toContain(seed);
		const fairOpen = await read(`/coinflip/coinflips/fair?hash=${stored.hash}`);
		expect(fairOpen.status).toBe(404);
		expect(fairOpen.raw).not.toContain(seed);

		const joiner = await makeUser();
		const joined = await post(`/coinflip/coinflips/${number}/join`, joiner.id, {
			items: await makeStakeItems(joiner, [500]),
		});
		expect(joined.status).toBe(200);

		const done = await read<{
			publicSeed: string;
			serverSeed: string;
			winningSide: number;
		}>(`/coinflip/coinflips/${number}`);
		expect(done.body.serverSeed).toBe(seed);
		expect(done.body.winningSide).toBe(stored.win as number);
		expect(
			coinflipHash(seed, done.body.winningSide, done.body.publicSeed)
		).toBe(stored.hash);
		const fair = await read<{ matches: boolean; serverSeed: string }>(
			`/coinflip/coinflips/fair?hash=${stored.hash}`
		);
		expect(fair.status).toBe(200);
		expect(fair.body.serverSeed).toBe(seed);
		expect(fair.body.matches).toBe(true);
	});
});

describe("giveaway seeds", () => {
	test("hidden while active (by id and number); revealed, valid and winner recomputes after the draw", async () => {
		const host = await makeUser();
		const created = await post("/casino/giveaways", host.id, {
			itemIds: await makeStakeItems(host, [300]),
			durationSec: 3600,
			maxEntries: 0,
			message: "",
			title: "Seed test",
		});
		expect(created.status).toBe(201);
		const { id, number } = (await created.json()) as {
			id: string;
			number: number;
		};
		const players = await Promise.all([makeUser(), makeUser(), makeUser()]);
		for (const p of players) {
			// biome-ignore lint/performance/noAwaitInLoops: entry order matters
			expect((await post(`/casino/giveaways/${id}/join`, p.id)).status).toBe(
				200
			);
		}
		const stored = await GiveawayModel.findById(id)
			.select("+serverSeed")
			.lean();
		if (!stored) {
			throw new Error("giveaway missing");
		}
		const seed = stored.serverSeed;
		expect(hashSeed(seed)).toBe(stored.serverSeedHash);

		for (const path of [
			`/casino/giveaways/${id}`,
			`/casino/giveaways/${number}`,
		]) {
			for (const viewer of [undefined, host.id, players[0]?.id]) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential reads
				const open = await read(path, viewer);
				expect(open.status).toBe(200);
				expect(open.body.serverSeed).toBeNull();
				expect(open.body.seedValid).toBeNull();
				expect(open.body.serverSeedHash).toBe(stored.serverSeedHash);
				expect(open.raw).not.toContain(seed);
			}
		}
		for (const path of [
			"/casino/giveaways",
			`/casino/giveaways/status?ids=${id}`,
			`/casino/giveaways/${id}/entries`,
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential reads
			expect((await read(path)).raw).not.toContain(seed);
		}

		await GiveawayModel.updateOne(
			{ _id: id },
			{ $set: { endsAt: new Date(Date.now() - 1000) } }
		);
		expect(await drawExpiredGiveaways()).toHaveLength(1);

		const done = await read<{
			clientSeed: string;
			seedValid: boolean;
			serverSeed: string;
			serverSeedHash: string;
			winner: { id: string } | null;
		}>(`/casino/giveaways/${number}`);
		expect(done.body.serverSeed).toBe(seed);
		expect(done.body.seedValid).toBe(true);
		expect(verifySeed(done.body.serverSeed, done.body.serverSeedHash)).toBe(
			true
		);
		const entries = await GiveawayEntryModel.find({ giveawayId: id })
			.sort({ _id: 1 })
			.lean();
		const index = rollInt(seed, done.body.clientSeed, number, entries.length);
		expect(done.body.winner?.id).toBe(String(entries[index]?.userId));
	});
});

describe("lottery seeds", () => {
	test("hidden while open (current, verify, history); revealed, valid and winning ticket recomputes after the draw", async () => {
		const lottery = await ensureOpenLottery();
		const lotteryId = String(lottery._id);
		const stored = await LotteryModel.findById(lotteryId)
			.select("+serverSeed")
			.lean();
		if (!stored) {
			throw new Error("lottery missing");
		}
		const seed = stored.serverSeed;
		const host = await makeUser();
		expect(
			(
				await post(`/casino/lottery/${lotteryId}/contribute`, host.id, {
					itemIds: await makeStakeItems(host, [400]),
				})
			).status
		).toBe(200);
		const players = await Promise.all([
			makeUser({ luckycoins: 5 }),
			makeUser({ luckycoins: 5 }),
		]);
		for (const [i, p] of players.entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: ticket order matters
			const res = await post(`/casino/lottery/${lotteryId}/tickets`, p.id, {
				amount: 2,
				start: i * 2 + 1,
			});
			expect(res.status).toBe(200);
		}

		for (const viewer of [undefined, players[0]?.id]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential reads
			const current = await read("/casino/lottery", viewer);
			expect(current.status).toBe(200);
			expect(current.raw).toContain(stored.serverSeedHash);
			expect(current.raw).not.toContain(seed);
		}
		const verifyOpen = await read(
			`/casino/lottery/verify?hash=${stored.serverSeedHash}`
		);
		expect(verifyOpen.body).toEqual({
			ended: false,
			found: true,
			number: stored.number,
		});
		const historyOpen = await read<{ items: unknown[] }>(
			"/casino/lottery/history"
		);
		expect(historyOpen.body.items).toEqual([]);
		expect(historyOpen.raw).not.toContain(seed);

		await LotteryModel.updateOne(
			{ _id: lotteryId },
			{ $set: { drawAt: new Date(Date.now() - 1000) } }
		);
		expect((await drawDueLotteries()).drawn).toHaveLength(1);

		const verified = await read<{
			clientSeed: string;
			serverSeed: string;
			ticketCount: number;
			valid: boolean;
			winningIndex: number;
			winningTicket: number;
		}>(`/casino/lottery/verify?hash=${stored.serverSeedHash}`);
		expect(verified.body.serverSeed).toBe(seed);
		expect(verified.body.valid).toBe(true);
		expect(verified.body.ticketCount).toBe(4);
		expect(
			lotteryWinningIndex(seed, verified.body.clientSeed, stored.number, 4)
		).toBe(verified.body.winningIndex);
		expect(verified.body.winningTicket).toBe(verified.body.winningIndex + 1);

		const history = await read<{
			items: { id: string; serverSeed: string | null }[];
		}>("/casino/lottery/history");
		expect(history.body.items.map((l) => l.id)).toEqual([lotteryId]);
		expect(history.body.items[0]?.serverSeed).toBe(seed);
		// The next (open) lottery's seed is not exposed by the current view.
		const next = await LotteryModel.findOne({ status: "open" })
			.select("+serverSeed")
			.lean();
		expect(next).toBeTruthy();
		expect((await read("/casino/lottery")).raw).not.toContain(
			next?.serverSeed as string
		);
	});
});
