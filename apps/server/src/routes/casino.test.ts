// HTTP-level checks of the casino spend routes (safe attempts, lottery tickets
// and contributions, giveaway create/join): Idempotency-Key required, exact
// replays return the stored result without spending again, and concurrent
// requests with distinct keys cannot overspend. Also the stake picker
// (GET /stake-items) that offers the caller's inventory items.
import { beforeEach, describe, expect, test } from "bun:test";

import { IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts/idempotency";
import {
	GiveawayEntryModel,
	GiveawayModel,
	LotteryModel,
	LotteryTicketModel,
	SafeAttemptModel,
	SafeModel,
} from "@hype/db";

import { buildTestClient, errorCode } from "../services/casino/test-app";
import {
	clearCollections,
	inventoryOf,
	makeStakeItems,
	makeUser,
	profileOf,
	setupTestDb,
	testDbUrl,
} from "../services/casino/test-helpers";

process.env.DATABASE_URL = testDbUrl("routes_casino");
process.env.JOBS_ENABLED = "false";
const { casinoRoutes } = await import("./casino");
const { ensureActiveSafe } = await import("../services/casino/safe");
const { ensureOpenLottery } = await import("../services/casino/lottery");
const { get, post } = await buildTestClient("/api/casino", (app) => {
	app.route("/api/casino", casinoRoutes);
});

setupTestDb("routes_casino");
beforeEach(clearCollections);

const wrongCode = async () => {
	const safe = await SafeModel.findById((await ensureActiveSafe())._id)
		.select("+code")
		.lean();
	return ((safe?.code ?? 0) + 1) % 10_000;
};

describe("GET /stake-items", () => {
	test("lists the caller's inventory items; a staked item leaves the list", async () => {
		const u = await makeUser();
		const [a, b] = (await makeStakeItems(u, [300, 400])) as [string, string];
		expect((await get("/stake-items")).status).toBe(401);
		const list = async () =>
			(
				(await (await get("/stake-items", u.id)).json()) as {
					items: { id: string }[];
				}
			).items.map((i) => i.id);
		expect((await list()).sort()).toEqual([a, b].sort());
		const lottery = await ensureOpenLottery();
		const res = await post(`/lottery/${lottery._id}/contribute`, u.id, {
			itemIds: [a],
		});
		expect(res.status).toBe(200);
		expect(await list()).toEqual([b]);
	});
});

describe("POST /safe/try", () => {
	test("requires an Idempotency-Key", async () => {
		const u = await makeUser({ luckycoins: 5 });
		const res = await post(
			"/safe/try",
			u.id,
			{ code: await wrongCode() },
			null
		);
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBe("IDEMPOTENCY_KEY_REQUIRED");
		expect((await profileOf(u.id))?.luckycoins).toBe(5);
	});

	test("exact replay charges once and returns the stored result (not CODE_TRIED)", async () => {
		const u = await makeUser({ luckycoins: 10 });
		const body = { code: await wrongCode() };
		const key = crypto.randomUUID();
		const first = await post("/safe/try", u.id, body, key);
		expect(first.status).toBe(200);
		const replay = await post("/safe/try", u.id, body, key);
		expect(replay.status).toBe(200);
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(await replay.json()).toEqual(await first.json());
		expect((await profileOf(u.id))?.luckycoins).toBe(5);
		expect(await SafeAttemptModel.countDocuments({})).toBe(1);
	});

	test("concurrent attempts with distinct keys cannot overspend", async () => {
		const u = await makeUser({ luckycoins: 10 });
		const base = await wrongCode();
		const results = await Promise.all(
			Array.from({ length: 6 }, (_, i) =>
				post("/safe/try", u.id, { code: (base + i) % 10_000 })
			)
		);
		const ok = results.filter((r) => r.status === 200).length;
		// The real code may be among them; either way at most 2 attempts fit.
		expect(ok).toBeLessThanOrEqual(2);
		expect((await profileOf(u.id))?.luckycoins).toBe(10 - ok * 5);
	});
});

describe("POST /lottery/:id/tickets and /contribute", () => {
	test("ticket replay returns the stored purchase and charges once", async () => {
		const u = await makeUser({ luckycoins: 10 });
		const lottery = await ensureOpenLottery();
		const key = crypto.randomUUID();
		const path = `/lottery/${lottery._id}/tickets`;
		const first = await post(path, u.id, { amount: 3, start: 1 }, key);
		expect(first.status).toBe(200);
		const replay = await post(path, u.id, { amount: 3, start: 1 }, key);
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(await replay.json()).toEqual(await first.json());
		expect((await profileOf(u.id))?.luckycoins).toBe(7);
		expect(await LotteryTicketModel.countDocuments({})).toBe(3);
	});

	test("concurrent purchases with distinct keys are capped by the balance", async () => {
		const u = await makeUser({ luckycoins: 2 });
		const lottery = await ensureOpenLottery();
		const results = await Promise.all(
			Array.from({ length: 5 }, (_, i) =>
				post(`/lottery/${lottery._id}/tickets`, u.id, {
					amount: 1,
					start: 10 + i,
				})
			)
		);
		expect(results.filter((r) => r.status === 200)).toHaveLength(2);
		expect((await profileOf(u.id))?.luckycoins).toBe(0);
	});

	test("contribution replay does not pool twice; parallel contributions of one item → one", async () => {
		const u = await makeUser();
		const [a, b] = await makeStakeItems(u, [300, 400]);
		const lottery = await ensureOpenLottery();
		const path = `/lottery/${lottery._id}/contribute`;
		const key = crypto.randomUUID();
		await post(path, u.id, { itemIds: [a] }, key);
		const replay = await post(path, u.id, { itemIds: [a] }, key);
		expect(replay.status).toBe(200);
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		const parallel = await Promise.all([
			post(path, u.id, { itemIds: [b] }),
			post(path, u.id, { itemIds: [b] }),
		]);
		expect(parallel.map((r) => r.status).sort()).toEqual([200, 409]);
		expect((await LotteryModel.findById(lottery._id).lean())?.pot).toBe(700);
		expect(await inventoryOf(u.userId)).toHaveLength(0);
	});
});

describe("POST /giveaways and /giveaways/:id/join", () => {
	const body = (itemIds: string[]) => ({
		itemIds,
		durationSec: 3600,
		maxEntries: 0,
		message: "",
		title: "Gift",
	});

	test("create replay returns the same giveaway", async () => {
		const host = await makeUser();
		const items = await makeStakeItems(host, [100]);
		const key = crypto.randomUUID();
		const first = await post("/giveaways", host.id, body(items), key);
		expect(first.status).toBe(201);
		const replay = await post("/giveaways", host.id, body(items), key);
		expect(replay.status).toBe(201);
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(await replay.json()).toEqual(await first.json());
		expect(await GiveawayModel.countDocuments({})).toBe(1);
	});

	test("join replay returns the stored entry (not ENTERED); parallel joins → one entry", async () => {
		const host = await makeUser();
		const created = (await (
			await post("/giveaways", host.id, body(await makeStakeItems(host, [100])))
		).json()) as { id: string };
		const u = await makeUser();
		const key = crypto.randomUUID();
		const first = await post(`/giveaways/${created.id}/join`, u.id, {}, key);
		expect(first.status).toBe(200);
		const replay = await post(`/giveaways/${created.id}/join`, u.id, {}, key);
		expect(replay.status).toBe(200);
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		const v = await makeUser();
		const parallel = await Promise.all(
			Array.from({ length: 4 }, () =>
				post(`/giveaways/${created.id}/join`, v.id)
			)
		);
		expect(parallel.filter((r) => r.status === 200)).toHaveLength(1);
		expect(await GiveawayEntryModel.countDocuments({})).toBe(2);
	});
});
