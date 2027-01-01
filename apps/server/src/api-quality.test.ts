// Runtime checks of the r6 API review fixes, through the real app (sessions,
// CSRF, validation, onError):
//  - responses are explicit DTOs: no `__v`, `_id` only as an alias of `id`
//    (progression admin, servers admin/public, admin logs);
//  - stable error codes: INVALID_JSON, INVALID_CURSOR, SLUG_TAKEN,
//    SERVER_ADDRESS_TAKEN;
//  - request dates are ISO date-times (free text and epoch numbers → 400);
//  - list/money shapes: leaderboards `items`, server costs in cents;
//  - OpenAPI documents the Better Auth endpoints, RSS content types and 201s.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "./testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";

const {
	LawModuleModel,
	MapRequestModel,
	mongoose,
	NotificationModel,
	ServerConnectModel,
	ServerLogModel,
} = await import("@hype/db");
const { createApp } = await import("./app");
const { auth } = await import("./services");
const { ENV } = await import("./env.server");
const { makeUser, mintSession } = await import("./authz/personas");
const { sessionCookie } = await import("./testing/session-users");

const app = createApp();
const OBJECT_ID_RE = /^[a-f0-9]{24}$/;
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const env = { auth, origin: ORIGIN, secret: ENV.BETTER_AUTH_SECRET };
let rootCookie = "";
let rootId = "";

beforeAll(async () => {
	await mongoose.connection.asPromise();
	// Unique indexes (CampaignModel, GameServerModel) are the duplicate guards
	// under test: the reset re-ensures every model's indexes.
	await resetTestDatabase();
	const root = await makeUser(env, "root", "api-quality-root");
	rootId = root.id;
	rootCookie = sessionCookie(await mintSession(env, root.id), env.secret);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

function call(
	method: string,
	path: string,
	body?: unknown,
	init: { raw?: string; headers?: Record<string, string> } = {}
) {
	const payload =
		init.raw ?? (body === undefined ? undefined : JSON.stringify(body));
	return app.request(path, {
		...(payload === undefined ? {} : { body: payload }),
		headers: {
			"content-type": "application/json",
			cookie: rootCookie,
			"idempotency-key": crypto.randomUUID(),
			origin: ORIGIN,
			...init.headers,
		},
		method,
	});
}

async function json(res: Response): Promise<unknown> {
	return JSON.parse(await res.text());
}

/** Every `_id` key in a body must be a deprecated alias of `id`; no `__v`. */
function shapeViolations(value: unknown, path = "$"): string[] {
	if (Array.isArray(value)) {
		return value.flatMap((v, i) => shapeViolations(v, `${path}[${i}]`));
	}
	if (value === null || typeof value !== "object") {
		return [];
	}
	const obj = value as Record<string, unknown>;
	const own: string[] = [];
	if ("__v" in obj) {
		own.push(`${path}.__v`);
	}
	if ("_id" in obj && obj._id !== obj.id) {
		own.push(`${path}._id without a matching id`);
	}
	return [
		...own,
		...Object.entries(obj).flatMap(([k, v]) =>
			shapeViolations(v, `${path}.${k}`)
		),
	];
}

const errorCode = async (res: Response) =>
	((await json(res)) as { error?: { code?: string } }).error?.code;

describe("explicit DTOs (no __v, _id only as an alias of id)", () => {
	test("progression admin", async () => {
		await LawModuleModel.create({ code: "kill" });
		const quest = await call("POST", "/api/progression/admin/quests", {
			description: "Get 3 kills",
			enabled: true,
			endsAt: null,
			frequency: "normal",
			goal: 3,
			hard: false,
			pay: null,
			startsAt: null,
			task: { code: "kill" },
		});
		expect(quest.status).toBe(201);
		const questBody = (await json(quest)) as { id: string };
		expect(shapeViolations(questBody)).toEqual([]);
		expect(questBody.id).toMatch(OBJECT_ID_RE);

		const campaign = {
			banner: "",
			// A pass without rewards cannot be on.
			enabled: false,
			endsAt: "2026-12-01T00:00:00Z",
			name: "Winter",
			slug: "winter",
			startsAt: "2026-11-01T00:00:00+08:00",
		};
		const created = await call(
			"POST",
			"/api/progression/admin/campaigns",
			campaign
		);
		expect(created.status).toBe(201);
		expect(shapeViolations(await json(created))).toEqual([]);
		const duplicate = await call(
			"POST",
			"/api/progression/admin/campaigns",
			campaign
		);
		expect(duplicate.status).toBe(409);
		expect(await errorCode(duplicate)).toBe("SLUG_TAKEN");

		const contract = await call("POST", "/api/progression/admin/contracts", {
			chance: 50,
			description: "",
			enabled: true,
			expireSeconds: 3600,
			maxQuantity: 1,
			name: "Courier",
		});
		expect(contract.status).toBe(201);
		const contractBody = (await json(contract)) as { id: string };
		const patched = await call(
			"PATCH",
			`/api/progression/admin/contracts/${contractBody.id}`,
			{ enabled: false }
		);
		expect(patched.status).toBe(200);
		expect(shapeViolations(await json(patched))).toEqual([]);

		const overview = await call("GET", "/api/progression/admin/overview");
		const body = (await json(overview)) as {
			campaigns: unknown[];
			contracts: { taskCount: number }[];
			quests: unknown[];
		};
		expect(body.quests).toHaveLength(1);
		expect(body.campaigns).toHaveLength(1);
		expect(body.contracts[0]?.taskCount).toBe(0);
		expect(shapeViolations(body)).toEqual([]);
	});

	test("servers admin and public content", async () => {
		const news = await call("POST", "/api/updates/admin", {
			gameUntil: new Date(Date.now() + 86_400_000).toISOString(),
			summary: "Patch day",
			title: "Patch",
		});
		expect(news.status).toBe(201);
		expect(shapeViolations(await json(news))).toEqual([]);
		expect(
			(
				await call("POST", "/api/servers/admin/commands", {
					command: "!rtv",
					description: "Rock the vote",
				})
			).status
		).toBe(201);
		expect(
			(
				await call("POST", "/api/servers/admin/maps/bulk", {
					text: "pl_upward\nctf_2fort",
				})
			).status
		).toBe(201);
		const server = {
			address: "203.0.113.7:27015",
			region: "SEA",
		};
		const registered = await call(
			"POST",
			"/api/servers/admin/registry",
			server
		);
		expect(registered.status).toBe(201);
		const reg = (await json(registered)) as {
			server: Record<string, unknown>;
			token: string;
		};
		expect(shapeViolations(reg)).toEqual([]);
		expect(reg.server.hasToken).toBe(true);
		expect(reg.server).not.toHaveProperty("apiKeyHash");
		const again = await call("POST", "/api/servers/admin/registry", server);
		expect(again.status).toBe(409);
		expect(await errorCode(again)).toBe("SERVER_ADDRESS_TAKEN");

		await MapRequestModel.create({
			mapName: "koth_harvest",
			reason: "Fun map",
			steamId: "76561198000000001",
			type: "Map Addition",
			userId: rootId,
		});
		await ServerConnectModel.create({
			map: "pl_upward",
			server: "Titan #1",
			steamId: "76561198000000001",
		});

		for (const path of [
			"/api/updates/admin",
			"/api/servers/admin/registry",
			"/api/servers/admin/map-requests",
			"/api/servers/admin/connects",
			"/api/servers/news",
			"/api/servers/commands",
			"/api/servers/maps?scope=all",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time keeps failures readable
			const res = await call("GET", path);
			expect(res.status, path).toBe(200);
			const body = (await json(res)) as { items: unknown[] };
			expect(body.items.length, path).toBeGreaterThan(0);
			expect(shapeViolations(body), path).toEqual([]);
		}
	});

	test("admin logs and activity", async () => {
		await ServerLogModel.create({
			actorId: rootId,
			hostname: "titan",
			message: '"root <76561198000000001><>" kicked someone',
			name: "root",
			status: "required",
			steamId: "76561198000000001",
		});
		for (const path of [
			"/api/admin/logs",
			"/api/admin/activity?view=team",
			"/api/admin/activity?view=mine",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time keeps failures readable
			const res = await call("GET", path);
			expect(res.status, path).toBe(200);
			expect(shapeViolations(await json(res)), path).toEqual([]);
		}
	});
});

describe("stable error codes", () => {
	test("malformed JSON is 400 INVALID_JSON", async () => {
		const res = await call("POST", "/api/forum/threads", undefined, {
			raw: "{not json",
		});
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBe("INVALID_JSON");
	});

	test("an undecodable cursor is 400 INVALID_CURSOR, not the first page", async () => {
		await NotificationModel.create({
			category: "system",
			message: "hello",
			recipientId: rootId,
			title: "Hi",
			type: "test",
		});
		const ok = await call("GET", "/api/core/notifications?limit=1");
		expect(ok.status).toBe(200);
		const bad = await call("GET", "/api/core/notifications?limit=1&cursor=@@@");
		expect(bad.status).toBe(400);
		expect(await errorCode(bad)).toBe("INVALID_CURSOR");
	});

	test("a cursor with an impossible date or text for a date is a 400, not a 500 (#4177)", async () => {
		const id = "0123456789abcdef01234567";
		for (const payload of [
			{ d: 1, id, v: "nope" },
			{ id, v: "nope" },
			{ id, v: 1e20 },
		]) {
			const cursor = Buffer.from(JSON.stringify(payload)).toString("base64url");
			for (const list of ["/api/core/notifications", "/api/forum/threads"]) {
				// biome-ignore lint/performance/noAwaitInLoops: one read at a time
				const res = await call("GET", `${list}?limit=1&cursor=${cursor}`);
				expect(res.status).toBe(400);
				expect(await errorCode(res)).toBe("INVALID_CURSOR");
			}
		}
	});

	test("POST /api/tradebot/orders goes through idempotent() (UUID key)", async () => {
		const missing = await call(
			"POST",
			"/api/tradebot/orders",
			{ months: 1 },
			{ headers: { "idempotency-key": "" } }
		);
		expect(missing.status).toBe(400);
		expect(await errorCode(missing)).toBe("IDEMPOTENCY_KEY_REQUIRED");
		const notUuid = await call(
			"POST",
			"/api/tradebot/orders",
			{ months: 1 },
			{ headers: { "idempotency-key": "0123456789abcdef0123456789abcdef" } }
		);
		expect(notUuid.status).toBe(400);
		expect(await errorCode(notUuid)).toBe("IDEMPOTENCY_KEY_INVALID");
	});

	test("request dates must be ISO date-times", async () => {
		const freeText = await call(
			"GET",
			"/api/events/range?from=Oct%201%202026&to=Nov%2030%202026"
		);
		expect(freeText.status).toBe(400);
		expect(await errorCode(freeText)).toBe("VALIDATION_ERROR");
		const iso = await call(
			"GET",
			"/api/events/range?from=2026-10-01T00:00:00Z&to=2026-11-01T00:00:00Z"
		);
		expect(iso.status).toBe(200);
	});
});

describe("list and money shapes", () => {
	test("leaderboards return items (rows kept as a deprecated alias)", async () => {
		const res = await call("GET", "/api/stats/leaderboards/overall?limit=5");
		expect(res.status).toBe(200);
		const body = (await json(res)) as { items: unknown[]; rows: unknown[] };
		expect(Array.isArray(body.items)).toBe(true);
		expect(body.rows).toEqual(body.items);
	});

	test("server costs carry integer cents", async () => {
		const res = await call("GET", "/api/servers/costs");
		const body = (await json(res)) as {
			goal: number;
			goalCents: number;
			raisedCents: number;
		};
		expect(Number.isInteger(body.goalCents)).toBe(true);
		expect(body.goalCents).toBe(Math.round(body.goal * 100));
		expect(Number.isInteger(body.raisedCents)).toBe(true);
	});
});

describe("OpenAPI", () => {
	interface Operation {
		parameters?: { name: string }[];
		responses: Record<
			string,
			{ content?: Record<string, unknown> } | undefined
		>;
	}
	let paths: Record<string, Record<string, Operation | undefined> | undefined> =
		{};
	beforeAll(async () => {
		const spec = (await json(await app.request("/api/openapi.json"))) as {
			paths: typeof paths;
		};
		({ paths } = spec);
	});
	const op = (path: string, method: string): Operation | undefined =>
		paths[path]?.[method];
	const response = (path: string, method: string, status: string) =>
		op(path, method)?.responses[status];

	test("documents the Better Auth endpoints the apps call", () => {
		for (const [path, method] of [
			["/api/auth/steam/exchange", "post"],
			["/api/auth/steam/desktop/exchange", "post"],
			["/api/auth/launcher/web-code", "post"],
			["/api/auth/launcher/web", "get"],
			["/api/auth/steam/sign-in", "get"],
			["/api/auth/sign-out", "post"],
			["/api/auth/get-session", "get"],
		] as const) {
			expect(op(path, method), path).toBeDefined();
		}
	});

	test("RSS, redirects, 201s and inline query params", () => {
		expect(
			Object.keys(response("/api/forum/rss", "get", "200")?.content ?? {})
		).toEqual(["application/rss+xml"]);
		expect(
			response("/api/game/v1/public/motd/{token}", "get", "302")
		).toBeDefined();
		expect(response("/api/social/posts", "post", "201")).toBeDefined();
		expect(response("/api/tradebot/orders", "post", "201")).toBeDefined();
		expect(
			op("/api/support/admin/tickets.rss", "get")?.parameters?.map(
				(p) => p.name
			)
		).toContain("token");
		expect(response("/api/servers/version/ci", "post", "401")).toBeDefined();
	});
});
