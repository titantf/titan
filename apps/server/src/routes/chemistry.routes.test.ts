// /api/chemistry over HTTP: the staff role matrix (list: admin, grant: root,
// never to oneself), the player flow (start, add, complete) and idempotent
// replays (a retried request with the same key moves nothing twice).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";
process.env.CLIENT_IP_HEADER = "x-real-ip";

const { InventoryItemModel, mongoose, ServerLogModel, StoreItemModel } =
	await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
const { grantItems } = await import("../services/inventory/testing");
const { makeUser, mintSession } = await import("../authz/personas");
const { sessionCookie } = await import("../testing/session-users");

const EVENT_PRIZE_RE = /reason: event prize/u;
const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const env = { auth, origin: ORIGIN, secret: ENV.BETTER_AUTH_SECRET };
let ip = 0;

function req(
	method: string,
	path: string,
	cookie: string,
	body?: unknown,
	key: string = randomUUID()
) {
	ip += 1;
	return app.request(path, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers: {
			...(body === undefined ? {} : { "content-type": "application/json" }),
			cookie,
			"idempotency-key": key,
			origin: ORIGIN,
			"x-real-ip": `10.45.0.${ip % 250}`,
		},
		method,
	});
}

async function persona(role: string, label: string) {
	const user = await makeUser(env, role, label);
	const cookie = sessionCookie(await mintSession(env, user.id), env.secret);
	return { ...user, cookie };
}

beforeAll(resetTestDatabase, 60_000);
afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const makeTarget = (name: string) =>
	StoreItemModel.create({ name, price: 400, quality: "Rare", type: "Badge" });

describe("staff role matrix", () => {
	test("list runs: admin and root, not a mod or a player", async () => {
		for (const [role, status] of [
			["user", 403],
			["mod", 403],
			["admin", 200],
			["root", 200],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one persona at a time
			const p = await persona(role, `chem-list-${role}`);
			const res = await req("GET", "/api/chemistry/admin/sets", p.cookie);
			expect(res.status).toBe(status);
		}
	});

	test("grant: root only, never to oneself, logged with the reason", async () => {
		const target = await makeTarget("Chem Grant Charm");
		const player = await persona("user", "chem-grant-player");
		const body = (steamId: string) => ({
			rarity: "Divine",
			reason: "event prize",
			steamId,
			targetItemId: String(target._id),
		});
		const admin = await persona("admin", "chem-grant-admin");
		expect(
			(
				await req(
					"POST",
					"/api/chemistry/admin/grants",
					admin.cookie,
					body(player.steamId)
				)
			).status
		).toBe(403);
		const root = await persona("root", "chem-grant-root");
		const self = await req(
			"POST",
			"/api/chemistry/admin/grants",
			root.cookie,
			body(root.steamId)
		);
		expect(self.status).toBe(403);
		const ok = await req(
			"POST",
			"/api/chemistry/admin/grants",
			root.cookie,
			body(player.steamId)
		);
		expect(ok.status).toBe(201);
		expect(await InventoryItemModel.countDocuments({ userId: player.id })).toBe(
			1
		);
		expect(
			await ServerLogModel.countDocuments({ message: EVENT_PRIZE_RE })
		).toBe(1);
		const noReason = await req(
			"POST",
			"/api/chemistry/admin/grants",
			root.cookie,
			{
				...body(player.steamId),
				reason: "",
			}
		);
		expect(noReason.status).toBe(400);
	});
});

describe("player flow", () => {
	test("start, add (replayed), complete (replayed): each moves once", async () => {
		const root = await persona("root", "chem-flow-root");
		const player = await persona("user", "chem-flow-player");
		const target = await makeTarget("Chem Flow Charm");
		const granted = await req(
			"POST",
			"/api/chemistry/admin/grants",
			root.cookie,
			{
				rarity: "Holy",
				reason: "flow test",
				steamId: player.steamId,
				targetItemId: String(target._id),
			}
		);
		const { inventoryId } = (await granted.json()) as { inventoryId: string };
		const started = await req("POST", "/api/chemistry/sets", player.cookie, {
			inventoryId,
		});
		expect(started.status).toBe(201);
		const run = (await started.json()) as { id: string; needed: number };
		await grantItems(
			{ steamId: player.steamId, userId: player.id },
			target._id,
			run.needed
		);
		const addKey = randomUUID();
		const half = Math.floor(run.needed / 2);
		for (let i = 0; i < 2; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the replay must follow the first answer
			const res = await req(
				"POST",
				`/api/chemistry/sets/${run.id}/copies`,
				player.cookie,
				{ count: half, includeProtected: false },
				addKey
			);
			expect(res.status).toBe(200);
		}
		expect(
			await InventoryItemModel.countDocuments({ itemId: target._id })
		).toBe(run.needed - half);
		await req("POST", `/api/chemistry/sets/${run.id}/copies`, player.cookie, {
			count: run.needed,
			includeProtected: false,
		});
		const completeKey = randomUUID();
		const first = await req(
			"POST",
			`/api/chemistry/sets/${run.id}/complete`,
			player.cookie,
			{},
			completeKey
		);
		const replay = await req(
			"POST",
			`/api/chemistry/sets/${run.id}/complete`,
			player.cookie,
			{},
			completeKey
		);
		expect(first.status).toBe(200);
		expect(replay.status).toBe(200);
		const variants = await StoreItemModel.find({ parentId: target._id }).lean();
		expect(variants).toHaveLength(1);
		expect(
			await InventoryItemModel.countDocuments({ itemId: variants[0]?._id })
		).toBe(1);
		const overview = await req("GET", "/api/chemistry", player.cookie);
		const body = (await overview.json()) as {
			active: unknown[];
			completed: { item: { quality: string } }[];
		};
		expect(body.active).toHaveLength(0);
		expect(body.completed[0]?.item.quality).toBe("Holy");
	});

	test("another player cannot add to, complete or abandon your run", async () => {
		const root = await persona("root", "chem-idor-root");
		const owner = await persona("user", "chem-idor-owner");
		const thief = await persona("user", "chem-idor-thief");
		const target = await makeTarget("Chem Idor Charm");
		const granted = await req(
			"POST",
			"/api/chemistry/admin/grants",
			root.cookie,
			{
				rarity: "Holy",
				reason: "idor test",
				steamId: owner.steamId,
				targetItemId: String(target._id),
			}
		);
		const { inventoryId } = (await granted.json()) as { inventoryId: string };
		const stolenStart = await req("POST", "/api/chemistry/sets", thief.cookie, {
			inventoryId,
		});
		expect(stolenStart.status).toBe(404);
		const started = await req("POST", "/api/chemistry/sets", owner.cookie, {
			inventoryId,
		});
		const run = (await started.json()) as { id: string };
		for (const path of ["copies", "complete", "abandon"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one probe at a time
			const res = await req(
				"POST",
				`/api/chemistry/sets/${run.id}/${path}`,
				thief.cookie,
				path === "copies" ? { count: 1 } : {}
			);
			expect(res.status).toBe(404);
		}
	});
});
