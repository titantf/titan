// Search, order and filters of the casino histories (Break the Safe and
// lottery): a word names a winner (name or SteamID) or is a round number.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { LotteryModel, mongoose, ProfileModel, SafeModel } = await import(
	"@hype/db"
);
const { routeHarness } = await import("../testing/route-harness");
const { get, makeUser } = await routeHarness();

type Player = Awaited<ReturnType<typeof makeUser>>;

interface HistoryPage {
	items: { number: number }[];
	nextCursor: string | null;
	total?: number;
}

let medic: Player;
let scout: Player;

const DAY = 86_400_000;
const oid = (id: string) => new mongoose.Types.ObjectId(id);

async function safe(number: number, winner: Player | null) {
	await SafeModel.create({
		code: number,
		endedAt: new Date(Date.now() - (10 - number) * DAY),
		hash: `${number}`.padStart(64, "a"),
		number,
		publicSeed: "0101010101",
		serverSeed: `seed-${number}`,
		status: winner ? "unlocked" : "exploded",
		...(winner
			? { winnerId: oid(winner.id), winnerSteamId: winner.steamId }
			: {}),
	});
}

async function lottery(number: number, winner: Player | null) {
	await LotteryModel.create({
		clientSeed: "c",
		drawAt: new Date(Date.now() - (20 - number) * DAY),
		number,
		serverSeed: `seed-${number}`,
		serverSeedHash: `${number}`.padStart(64, "b"),
		startedAt: new Date(Date.now() - (21 - number) * DAY),
		status: "drawn",
		...(winner ? { winnerId: oid(winner.id) } : {}),
	});
}

beforeAll(async () => {
	await resetTestDatabase();
	medic = await makeUser("Doctor Medic");
	scout = await makeUser("Speedy Scout");
	await safe(1, medic);
	await safe(2, null);
	await safe(3, scout);
	await safe(4, medic);
	await lottery(10, medic);
	await lottery(11, scout);
	await lottery(12, null);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const numbers = (page: HistoryPage) => page.items.map((r) => r.number);
const SAFES = "/api/casino/safe/history";
const LOTTERIES = "/api/casino/lottery/history";

describe("GET /api/casino/safe/history", () => {
	test("without params: every ended safe, newest first, no total", async () => {
		const res = await get<HistoryPage>(SAFES);
		expect(numbers(res.body)).toEqual([4, 3, 2, 1]);
		expect(res.body.total).toBeUndefined();
	});

	test("q finds the opener by name or SteamID, or the safe number", async () => {
		const byName = await get<HistoryPage>(`${SAFES}?q=MEDIC`);
		expect(numbers(byName.body)).toEqual([4, 1]);
		expect(byName.body.total).toBe(2);
		const bySteamId = await get<HistoryPage>(`${SAFES}?q=${scout.steamId}`);
		expect(numbers(bySteamId.body)).toEqual([3]);
		expect(numbers((await get<HistoryPage>(`${SAFES}?q=%233`)).body)).toEqual([
			3,
		]);
		// Bare digits are also part of a SteamID (scout's ends in 2).
		expect(numbers((await get<HistoryPage>(`${SAFES}?q=2`)).body)).toEqual([
			3, 2,
		]);
	});

	test("no match, regex characters and an absurd q", async () => {
		const none = await get<HistoryPage>(`${SAFES}?q=pyro`);
		expect(none.body).toEqual({ items: [], nextCursor: null, total: 0 });
		expect((await get<HistoryPage>(`${SAFES}?q=.*`)).body.items).toEqual([]);
		expect((await get(`${SAFES}?q=${"a".repeat(501)}`)).status).toBe(400);
	});

	test("oldest first, outcome filter, and the filter with q", async () => {
		const oldest = await get<HistoryPage>(`${SAFES}?sort=oldest`);
		expect(numbers(oldest.body)).toEqual([1, 2, 3, 4]);
		const exploded = await get<HistoryPage>(`${SAFES}?outcome=exploded`);
		expect(numbers(exploded.body)).toEqual([2]);
		const opened = await get<HistoryPage>(`${SAFES}?outcome=unlocked&q=scout`);
		expect(numbers(opened.body)).toEqual([3]);
	});

	test("unknown order or outcome falls back", async () => {
		const res = await get<HistoryPage>(`${SAFES}?sort=random&outcome=maybe`);
		expect(res.status).toBe(200);
		expect(numbers(res.body)).toEqual([4, 3, 2, 1]);
	});

	test("the cursor keeps the search and the order", async () => {
		const first = await get<HistoryPage>(`${SAFES}?q=medic&limit=1`);
		expect(numbers(first.body)).toEqual([4]);
		const next = encodeURIComponent(first.body.nextCursor ?? "");
		const second = await get<HistoryPage>(
			`${SAFES}?q=medic&limit=1&cursor=${next}`
		);
		expect(numbers(second.body)).toEqual([1]);
		expect(second.body.total).toBeUndefined();
		const up = await get<HistoryPage>(`${SAFES}?sort=oldest&limit=3`);
		const rest = await get<HistoryPage>(
			`${SAFES}?sort=oldest&limit=3&cursor=${encodeURIComponent(up.body.nextCursor ?? "")}`
		);
		expect([...numbers(up.body), ...numbers(rest.body)]).toEqual([1, 2, 3, 4]);
	});
});

describe("GET /api/casino/lottery/history", () => {
	test("q finds the winner or the lottery number", async () => {
		const res = await get<HistoryPage>(`${LOTTERIES}?q=speedy`);
		expect(numbers(res.body)).toEqual([11]);
		expect(res.body.total).toBe(1);
		const byNumber = await get<HistoryPage>(`${LOTTERIES}?q=%2312`);
		expect(numbers(byNumber.body)).toEqual([12]);
	});

	test("oldest first and won by me", async () => {
		const oldest = await get<HistoryPage>(`${LOTTERIES}?sort=oldest`);
		expect(numbers(oldest.body)).toEqual([10, 11, 12]);
		const mine = await get<HistoryPage>(`${LOTTERIES}?who=won`, medic);
		expect(numbers(mine.body)).toEqual([10]);
		const mineAndQ = await get<HistoryPage>(
			`${LOTTERIES}?who=won&q=scout`,
			medic
		);
		expect(mineAndQ.body.items).toEqual([]);
	});

	test("won by me is ignored signed out; unknown values fall back", async () => {
		const res = await get<HistoryPage>(`${LOTTERIES}?who=won`);
		expect(numbers(res.body)).toEqual([12, 11, 10]);
		const odd = await get<HistoryPage>(`${LOTTERIES}?who=lost&sort=x`);
		expect(numbers(odd.body)).toEqual([12, 11, 10]);
	});
});

describe("a private lottery winner (#4410)", () => {
	interface Winner {
		mine?: boolean;
		winner: { name: string; private: boolean; steamId: string | null } | null;
	}
	const VERIFY = `/api/casino/lottery/verify?hash=${"13".padStart(64, "b")}`;
	let hidden: Player;
	let mod: Player;

	beforeAll(async () => {
		hidden = await makeUser("Hidden Heavy");
		mod = await makeUser("Some Moderator", "mod");
		await ProfileModel.updateOne(
			{ steamId: hidden.steamId },
			{ $set: { "settings.privateInventory": true } }
		);
		await lottery(13, hidden);
	});

	const newest = async (viewer?: Player) =>
		(await get<{ items: Winner[] }>(`${LOTTERIES}?limit=1`, viewer)).body
			.items[0];

	test("has no name and no link, in the history and in the check of a draw", async () => {
		const rows = await Promise.all([
			newest(),
			newest(medic),
			get<Winner>(VERIFY).then(({ body }) => body),
		]);
		for (const row of rows) {
			expect(row?.winner).toMatchObject({
				name: "A private player",
				private: true,
				steamId: null,
			});
			expect(JSON.stringify(row)).not.toContain(hidden.id);
		}
	});

	test("the winner and moderators see who it is", async () => {
		expect(await newest(hidden)).toMatchObject({
			mine: true,
			winner: { name: "Hidden Heavy", steamId: hidden.steamId },
		});
		expect(await newest(mod)).toMatchObject({
			mine: false,
			winner: { name: "Hidden Heavy", private: true },
		});
		expect((await get<Winner>(VERIFY, mod)).body.winner?.name).toBe(
			"Hidden Heavy"
		);
	});

	test("a search finds them only for who may see the name", async () => {
		const found = async (q: string, viewer?: Player) =>
			numbers((await get<HistoryPage>(`${LOTTERIES}?q=${q}`, viewer)).body);
		expect(await found("heavy")).toEqual([]);
		expect(await found(hidden.steamId, medic)).toEqual([]);
		expect(await found("heavy", hidden)).toEqual([13]);
		expect(await found("heavy", mod)).toEqual([13]);
		// The number of the round is no secret.
		expect(await found("%2313")).toEqual([13]);
	});
});
