// HTTP-level checks of the coinflip routes: the stake picker and quote read
// the inventory; on the spend routes an Idempotency-Key is required, exact
// replays return the stored result without a second spend, and concurrent
// requests cannot stake one item twice.
import { beforeEach, describe, expect, test } from "bun:test";

import { IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts/idempotency";
import {
	BankItemModel,
	CoinflipModel,
	InventoryItemModel,
	JackpotModel,
} from "@hype/db";

import { buildTestClient, errorCode } from "../services/casino/test-app";
import {
	clearCollections,
	makeUser,
	setupTestDb,
	testDbUrl,
} from "../services/casino/test-helpers";
import {
	clearInventory,
	makeStakeItems,
} from "../services/coinflip/stake-test-helpers";

process.env.DATABASE_URL = testDbUrl("routes_coinflip");
process.env.JOBS_ENABLED = "false";
const { coinflipRoutes } = await import("./coinflip");
const { ensureCurrentRound } = await import("../services/coinflip/jackpot");
const { get, post } = await buildTestClient("/api/coinflip", (app) => {
	app.route("/api/coinflip", coinflipRoutes);
});

setupTestDb("routes_coinflip");
beforeEach(async () => {
	await clearCollections();
	await clearInventory();
});

describe("stake items", () => {
	test("GET /stake-items lists the viewer's inventory rows", async () => {
		const u = await makeUser();
		const other = await makeUser();
		const [cheap = "", free = ""] = await makeStakeItems(u, [250, 0]);
		await makeStakeItems(other, [900]);
		expect((await get("/stake-items")).status).toBe(401);

		const res = await get("/stake-items", u.id);
		expect(res.status).toBe(200);
		const { items } = (await res.json()) as {
			items: { id: string; name: string; price: number }[];
		};
		expect(items.map((i) => i.id).sort()).toEqual([cheap, free].sort());
		expect(items.find((i) => i.id === cheap)?.name).toBe("Item 0");

		const jackpot = (await (
			await get("/stake-items?for=jackpot", u.id)
		).json()) as { items: { id: string }[] };
		expect(jackpot.items.map((i) => i.id)).toEqual([cheap]);
	});

	test("POST /stake-items/quote prices only the viewer's own rows", async () => {
		const u = await makeUser();
		const other = await makeUser();
		const mine = await makeStakeItems(u, [300, 200]);
		const theirs = await makeStakeItems(other, [5000]);
		const res = await post("/stake-items/quote", u.id, {
			ids: [...mine, ...theirs],
		});
		expect(res.status).toBe(200);
		const quote = (await res.json()) as { available: string[]; total: number };
		expect(quote.total).toBe(500);
		expect(quote.available.sort()).toEqual([...mine].sort());

		// A staked row is not in the inventory any more.
		await post("/coinflips", u.id, { items: [mine[0]], side: 1 });
		const after = (await (
			await post("/stake-items/quote", u.id, { ids: mine })
		).json()) as { available: string[]; total: number };
		expect(after).toEqual({ available: [mine[1] as string], total: 200 });
	});
});

describe("POST /coinflips", () => {
	test("requires an Idempotency-Key", async () => {
		const u = await makeUser();
		const items = await makeStakeItems(u, [100]);
		const res = await post("/coinflips", u.id, { items, side: 1 }, null);
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBe("IDEMPOTENCY_KEY_REQUIRED");
		expect(await CoinflipModel.countDocuments({})).toBe(0);
	});

	test("exact replay returns the same flip; a new key cannot reuse the items", async () => {
		const u = await makeUser();
		const items = await makeStakeItems(u, [100, 200]);
		const key = crypto.randomUUID();
		const first = await post("/coinflips", u.id, { items, side: 1 }, key);
		expect(first.status).toBe(201);
		const replay = await post("/coinflips", u.id, { items, side: 1 }, key);
		expect(replay.status).toBe(201);
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(await replay.json()).toEqual(await first.json());
		expect(await CoinflipModel.countDocuments({})).toBe(1);
		const again = await post("/coinflips", u.id, { items, side: 1 });
		expect(again.status).toBe(409);
		expect(await errorCode(again)).toBe("ITEM_UNAVAILABLE");
		const reused = await post("/coinflips", u.id, { items, side: 2 }, key);
		expect(reused.status).toBe(409);
		expect(await errorCode(reused)).toBe("IDEMPOTENCY_KEY_REUSED");
	});

	test("concurrent creates with distinct keys and the same items → one flip", async () => {
		const u = await makeUser();
		const items = await makeStakeItems(u, [100]);
		const results = await Promise.all(
			Array.from({ length: 5 }, () =>
				post("/coinflips", u.id, { items, side: 1 })
			)
		);
		expect(results.filter((r) => r.status === 201)).toHaveLength(1);
		expect(await CoinflipModel.countDocuments({})).toBe(1);
	});
});

describe("POST /coinflips/:number/join and /cancel", () => {
	test("join replay returns the stored result; concurrent joiners → one winner", async () => {
		const host = await makeUser();
		const created = (await (
			await post("/coinflips", host.id, {
				items: await makeStakeItems(host, [500]),
				side: 1,
			})
		).json()) as { number: number };
		const joiners = await Promise.all([makeUser(), makeUser(), makeUser()]);
		const keys = joiners.map(() => crypto.randomUUID());
		const bodies = await Promise.all(
			joiners.map(async (j) => ({ items: await makeStakeItems(j, [500]) }))
		);
		const results = await Promise.all(
			joiners.map((j, i) =>
				post(`/coinflips/${created.number}/join`, j.id, bodies[i], keys[i])
			)
		);
		const okIndex = results.findIndex((r) => r.status === 200);
		expect(results.filter((r) => r.status === 200)).toHaveLength(1);
		expect(results.filter((r) => r.status === 409)).toHaveLength(2);
		const winner = joiners[okIndex];
		if (!winner) {
			throw new Error("no winner");
		}
		const firstBody = await results[okIndex]?.json();
		const replay = await post(
			`/coinflips/${created.number}/join`,
			winner.id,
			bodies[okIndex],
			keys[okIndex]
		);
		expect(replay.status).toBe(200);
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(await replay.json()).toEqual(firstBody);
		// Losing joiners' items stay in their inventories.
		expect(await BankItemModel.countDocuments({ locked: true })).toBe(0);
		const refused = bodies
			.filter((_, i) => i !== okIndex)
			.flatMap((body) => body.items);
		expect(
			await InventoryItemModel.countDocuments({ _id: { $in: refused } })
		).toBe(2);
	});

	test("cancel replay returns the stored result instead of NOT_FOUND", async () => {
		const host = await makeUser();
		const created = (await (
			await post("/coinflips", host.id, {
				items: await makeStakeItems(host, [500]),
				side: 2,
			})
		).json()) as { number: number };
		const key = crypto.randomUUID();
		const first = await post(
			`/coinflips/${created.number}/cancel`,
			host.id,
			{},
			key
		);
		expect(first.status).toBe(200);
		const replay = await post(
			`/coinflips/${created.number}/cancel`,
			host.id,
			{},
			key
		);
		expect(replay.status).toBe(200);
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		const fresh = await post(`/coinflips/${created.number}/cancel`, host.id);
		expect(fresh.status).toBe(404);
	});
});

describe("POST /jackpot/rounds/:round/deposit", () => {
	test("replay returns the stored deposit; parallel deposits by one user → one entry", async () => {
		const u = await makeUser();
		const { round } = await ensureCurrentRound();
		const items = await makeStakeItems(u, [100, 100, 100, 100]);
		const key = crypto.randomUUID();
		const first = await post(
			`/jackpot/rounds/${round}/deposit`,
			u.id,
			{ items: [items[0]] },
			key
		);
		expect(first.status).toBe(201);
		const replay = await post(
			`/jackpot/rounds/${round}/deposit`,
			u.id,
			{ items: [items[0]] },
			key
		);
		expect(replay.status).toBe(201);
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		const parallel = await Promise.all(
			items
				.slice(1)
				.map((id) =>
					post(`/jackpot/rounds/${round}/deposit`, u.id, { items: [id] })
				)
		);
		expect(parallel.every((r) => r.status === 409)).toBe(true);
		const jp = await JackpotModel.findOne({ round }).lean();
		expect(jp?.participants).toHaveLength(1);
		expect(jp?.sum).toBe(100);
	});
});
