// Route tests for the servers package: the server list, monthly costs and
// idempotent staff/user mutations (RCON, registry, map requests, restock).
// Raid link, chart rollups and TTL retention are in stats-retention.test.ts.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	spyOn,
	test,
} from "bun:test";
import type { Hono as HonoType } from "hono";

import type { AppEnv } from "../../lib/http";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const DB_URL =
	process.env.TEST_DATABASE_URL_SERVERS_ROUTES ?? SERVER_TEST_DB_URL;
// The server modules connect on import: point them at the test database first.
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	DailyRaidModel,
	DonationModel,
	GameServerModel,
	HeartbeatSeedModel,
	IdempotencyRecordModel,
	MapRequestModel,
	mongoose,
	RconCommandModel,
	ServerStatDailyModel,
	ServerStatModel,
	ServersConfigModel,
} = await import("@hype/db");
const { Hono } = await import("hono");
const { onError } = await import("../../lib/http");
const { adminRoutes } = await import("../../routes/servers/admin");
const { publicRoutes } = await import("../../routes/servers/public");
const { broadcastRestock, RESTOCK_MESSAGES } = await import(
	"../progression/contracts"
);
const { getServerCosts } = await import("./costs");
const { clearServerStatsCache } = await import("./stats");

const STEAM = "76561198000004321";
const USER_ID = new mongoose.Types.ObjectId();

function buildApp(role = "admin"): HonoType<AppEnv> {
	const app = new Hono<AppEnv>();
	app.use(async (c, next) => {
		c.set("user", {
			id: String(USER_ID),
			name: "Staff",
			role,
		} as unknown as NonNullable<AppEnv["Variables"]["user"]>);
		c.set("profile", {
			_id: new mongoose.Types.ObjectId(),
			name: "Staff",
			steamId: STEAM,
			userId: USER_ID,
		} as unknown as NonNullable<AppEnv["Variables"]["profile"]>);
		await next();
	});
	app.route("/admin", adminRoutes);
	app.route("/", publicRoutes);
	app.onError(onError);
	return app;
}

const app = buildApp();

const send = (
	method: string,
	path: string,
	body: unknown,
	key?: string | null
) => {
	const headers: Record<string, string> = {
		"content-type": "application/json",
	};
	if (key) {
		headers["idempotency-key"] = key;
	}
	return app.request(path, { body: JSON.stringify(body), headers, method });
};

beforeAll(async () => {
	if (mongoose.connection.readyState === 0) {
		await mongoose.connect(DB_URL);
	}
	await mongoose.connection.asPromise();
	await resetTestDatabase();
	await Promise.all(
		[
			DailyRaidModel,
			DonationModel,
			GameServerModel,
			HeartbeatSeedModel,
			IdempotencyRecordModel,
			MapRequestModel,
			RconCommandModel,
			ServerStatDailyModel,
			ServerStatModel,
			ServersConfigModel,
		].map(async (m) => {
			await m.createCollection();
			await m.syncIndexes();
		})
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	clearServerStatsCache();
	const collections = await mongoose.connection.db?.collections();
	await Promise.all((collections ?? []).map((c) => c.deleteMany({})));
});

/* --------------------------------- costs --------------------------------- */

describe("GET / (server browser)", () => {
	test("parallel polls share one read of the server list", async () => {
		const { clearCache } = await import("../stats/cache");
		clearCache("servers:views");
		const spy = spyOn(GameServerModel, "find");
		const [a, b, c] = await Promise.all([
			app.request("/"),
			app.request("/"),
			app.request("/?region=eu"),
		]);
		expect([a.status, b.status, c.status]).toEqual([200, 200, 200]);
		expect(spy).toHaveBeenCalledTimes(1);
		await app.request("/");
		expect(spy).toHaveBeenCalledTimes(1);
		spy.mockRestore();
		expect(((await c.json()) as { region: string }).region).toBe("eu");
	});

	test("the serialised body is reused per region, stamped when the views were computed", async () => {
		const { clearCache } = await import("../stats/cache");
		clearCache("servers:views");
		const first = await app.request("/");
		expect(first.headers.get("content-type")).toContain("application/json");
		const body = await first.text();
		await new Promise((resolve) => setTimeout(resolve, 20));
		// Same views: byte-identical body, `updatedAt` did not move.
		expect(await (await app.request("/")).text()).toBe(body);
		const eu = (await (await app.request("/?region=eu")).json()) as {
			region: string;
			updatedAt: string;
		};
		expect(eu.region).toBe("eu");
		expect(eu.updatedAt).toBe(
			(JSON.parse(body) as { updatedAt: string }).updatedAt
		);
		clearCache("servers:views");
		const fresh = (await (await app.request("/")).json()) as {
			updatedAt: string;
		};
		expect(fresh.updatedAt > eu.updatedAt).toBe(true);
	});
});

describe("GET /costs", () => {
	const NOW = new Date("2026-10-15T12:00:00Z");
	const donate = (amountCents: number, currency: string, date: Date) =>
		DonationModel.create({
			amountCents,
			currency,
			date,
			userId: new mongoose.Types.ObjectId(),
		});

	test("sums amountCents by payment date in the goal currency", async () => {
		await ServersConfigModel.create({
			key: "servers",
			monthlyGoal: 200,
			monthlyGoalCurrency: "SGD",
		});
		await donate(5000, "SGD", new Date("2026-10-02T00:00:00Z"));
		await donate(2550, "sgd", new Date("2026-10-10T00:00:00Z"));
		await donate(1000, "USD", new Date("2026-10-03T00:00:00Z"));
		// Last month's payment imported this month: counted by `date`, not createdAt.
		await donate(9900, "SGD", new Date("2026-09-30T23:59:59Z"));

		const costs = await getServerCosts(NOW);
		expect(costs.raised).toBe(75.5);
		expect(costs.goal).toBe(200);
		expect(costs.currency).toBe("SGD");
		expect(costs.percent).toBeCloseTo(37.75);
		expect(costs.width).toBeCloseTo(37.75);
		expect(costs.otherCurrencies).toEqual([
			{ amount: 10, amountCents: 1000, currency: "USD" },
		]);
		// Integer minor units next to the deprecated major-unit fields.
		expect(costs.raisedCents).toBe(7550);
		expect(costs.goalCents).toBe(20_000);
	});

	test("route reports a non-zero total and clamps the bar", async () => {
		await donate(50_000, "SGD", new Date());
		const res = await app.request("/costs");
		expect(res.status).toBe(200);
		const body = (await res.json()) as { raised: number; width: number };
		expect(body.raised).toBe(500);
		expect(body.width).toBe(100);
	});

	test("an empty month shows the 5% minimum bar", async () => {
		const costs = await getServerCosts(NOW);
		expect(costs.raised).toBe(0);
		expect(costs.width).toBe(5);
	});
});

/* ------------------------------ RCON (admin) ----------------------------- */

describe("POST /admin/rcon", () => {
	test("requires an Idempotency-Key", async () => {
		const server = await GameServerModel.create({
			address: "1.1.1.1:27015",
			region: "SEA",
		});
		const res = await send("POST", "/admin/rcon", {
			command: "status",
			serverId: String(server._id),
		});
		expect(res.status).toBe(400);
		expect(await RconCommandModel.countDocuments()).toBe(0);
	});

	test("an exact retry replays without queueing twice", async () => {
		const server = await GameServerModel.create({
			address: "1.1.1.2:27015",
			region: "SEA",
		});
		const key = crypto.randomUUID();
		const body = { command: "sm_kick x", serverId: String(server._id) };
		const first = await send("POST", "/admin/rcon", body, key);
		expect(first.status).toBe(201);
		const second = await send("POST", "/admin/rcon", body, key);
		expect(second.status).toBe(201);
		expect(second.headers.get("idempotent-replayed")).toBe("true");
		expect(await second.json()).toEqual(await first.json());
		expect(await RconCommandModel.countDocuments()).toBe(1);

		const reused = await send(
			"POST",
			"/admin/rcon",
			{ ...body, command: "quit" },
			key
		);
		expect(reused.status).toBe(409);
	});

	test("concurrent duplicates queue the command once", async () => {
		const server = await GameServerModel.create({
			address: "1.1.1.3:27015",
			region: "SEA",
		});
		const key = crypto.randomUUID();
		const body = { command: "changelevel x", serverId: String(server._id) };
		const results = await Promise.all(
			Array.from({ length: 6 }, () => send("POST", "/admin/rcon", body, key))
		);
		const statuses = results.map((r) => r.status);
		expect(statuses.filter((s) => s === 201).length).toBeGreaterThanOrEqual(1);
		expect(statuses.every((s) => s === 201 || s === 409)).toBe(true);
		expect(await RconCommandModel.countDocuments()).toBe(1);
	});

	test("mods cannot queue commands", async () => {
		const res = await buildApp("mod").request("/admin/rcon", {
			body: JSON.stringify({
				command: "status",
				serverId: String(new mongoose.Types.ObjectId()),
			}),
			headers: {
				"content-type": "application/json",
				"idempotency-key": crypto.randomUUID(),
			},
			method: "POST",
		});
		expect(res.status).toBe(403);
	});
});

/* ----------------------------- registry (admin) -------------------------- */

describe("POST /admin/registry", () => {
	test("a retried create returns the same server and token once", async () => {
		const key = crypto.randomUUID();
		const body = { address: "2.2.2.2:27015", region: "SEA" };
		const [a, b] = await Promise.all([
			send("POST", "/admin/registry", body, key),
			send("POST", "/admin/registry", body, key),
		]);
		expect([a.status, b.status].sort()).toEqual(
			a.status === b.status ? [201, 201] : [201, 409]
		);
		expect(await GameServerModel.countDocuments()).toBe(1);
		const replay = await send("POST", "/admin/registry", body, key);
		expect(replay.status).toBe(201);
		expect(replay.headers.get("idempotent-replayed")).toBe("true");
	});
});

/* --------------------------- map requests (user) ------------------------- */

describe("POST /maps/requests", () => {
	const body = {
		mapName: "pl_upward",
		reason: "Please add it",
		type: "Map Addition",
	};

	test("replays the stored request on retry and creates one row", async () => {
		const key = crypto.randomUUID();
		const first = await send("POST", "/maps/requests", body, key);
		expect(first.status).toBe(201);
		const second = await send("POST", "/maps/requests", body, key);
		expect(second.headers.get("idempotent-replayed")).toBe("true");
		expect(await second.json()).toEqual(await first.json());
		expect(await MapRequestModel.countDocuments()).toBe(1);
	});

	test("concurrent duplicates create one request", async () => {
		const key = crypto.randomUUID();
		const results = await Promise.all(
			Array.from({ length: 3 }, () => send("POST", "/maps/requests", body, key))
		);
		expect(results.some((r) => r.status === 201)).toBe(true);
		expect(await MapRequestModel.countDocuments()).toBe(1);
	});
});

/* ----------------------- progression restock broadcast ------------------- */

describe("broadcastRestock (typed RCON queue)", () => {
	test("queues every restock message on every server as a job", async () => {
		await GameServerModel.create([
			{ address: "3.3.3.1:27015", region: "SEA" },
			{ address: "3.3.3.2:27015", region: "EU" },
		]);
		expect(await broadcastRestock()).toBe(2 * RESTOCK_MESSAGES.length);
		const docs = await RconCommandModel.find({}).lean();
		expect(docs.every((d) => d.issuerJob === "website_job")).toBe(true);
	});
});
