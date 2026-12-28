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
	FxRateModel,
	GameServerModel,
	HeartbeatSeedModel,
	IdempotencyRecordModel,
	MapRequestMessageModel,
	MapRequestModel,
	MapRequestThreadModel,
	mongoose,
	PaymentOrderModel,
	RconCommandModel,
	ServerCostMonthModel,
	ServerStatDailyModel,
	ServerStatModel,
	ServersConfigModel,
	StartupInvoiceModel,
	SupportCounterModel,
	TradeBotDonationModel,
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
			MapRequestMessageModel,
			MapRequestModel,
			MapRequestThreadModel,
			RconCommandModel,
			ServerStatDailyModel,
			ServerStatModel,
			ServersConfigModel,
			SupportCounterModel,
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
	const user = () => new mongoose.Types.ObjectId();
	const donate = (amountCents: number, currency: string, date: Date) =>
		DonationModel.create({ amountCents, currency, date, userId: user() });

	test("every supporter payment this month, in USD at its day's rate (#954)", async () => {
		await FxRateModel.create({ day: "2026-09-30", perUsd: { SGD: 1.25 } });
		await donate(5000, "SGD", new Date("2026-10-02T00:00:00Z"));
		await donate(1000, "usd", new Date("2026-10-03T00:00:00Z"));
		// Last month's payment imported this month: counted by `date`, not createdAt.
		await donate(9900, "SGD", new Date("2026-09-30T23:59:59Z"));
		const paid = { fulfilledAt: new Date("2026-10-04T00:00:00Z") };
		await PaymentOrderModel.create([
			{
				...paid,
				amountCents: 499,
				polarOrderId: "o1",
				slug: "titan-plus",
				status: "fulfilled",
			},
			{
				...paid,
				amountCents: 1000,
				polarOrderId: "o2",
				refundedCents: 200,
				slug: "giftcard",
				status: "partially_refunded",
			},
			{
				...paid,
				amountCents: 5000,
				polarOrderId: "o3",
				slug: "exp-pack",
				status: "failed",
			},
		]);
		await TradeBotDonationModel.create({
			_id: "offer-1",
			receivedAt: new Date("2026-10-05T00:00:00Z"),
			state: "received",
			steamId: STEAM,
			valueCents: 250,
		});
		await StartupInvoiceModel.create({
			description: "Sponsored server",
			itemId: "plan",
			number: 1,
			orderId: user(),
			paidAt: new Date("2026-10-06T00:00:00Z"),
			priceCents: 699,
			status: "paid",
			userId: user(),
		});
		await donate(700, "JPY", new Date("2026-10-07T00:00:00Z"));

		const costs = await getServerCosts(NOW);
		expect(costs.currency).toBe("USD");
		expect(costs.bySource).toEqual([
			{ cents: 4000 + 1000 + 499, source: "plus" },
			{ cents: 800, source: "shop" },
			{ cents: 250, source: "donations" },
			{ cents: 699, source: "sponsors" },
		]);
		expect(costs.raisedCents).toBe(7248);
		expect(costs.otherCurrencies).toEqual([
			{ amount: 7, amountCents: 700, currency: "JPY" },
		]);
		// No cost read yet this month: no goal, nothing made up.
		expect(costs).toMatchObject({
			available: false,
			costCents: 0,
			goalCents: 0,
			month: "2026-10",
			servers: [],
			updatedAt: null,
		});
	});

	test("goal is the Azure month-end forecast, split per game server", async () => {
		const [a, b] = await GameServerModel.create([
			{
				address: "203.0.113.7:27015",
				alias: "Titan Payload",
				countryId: "sg",
				region: "SEA",
			},
			{
				address: "203.0.113.7:27016",
				alias: "203.0.113.7:27016",
				countryId: "SG",
				region: "SEA",
			},
		]);
		await ServerCostMonthModel.create({
			actualCents: 4000,
			fetchedAt: new Date("2026-10-15T06:23:00Z"),
			forecastCents: 9000,
			machines: [
				{
					cents: 3001,
					name: "vm-1",
					serverIds: [String(a?._id), String(b?._id)],
				},
				{ cents: 400, name: "vm-2" },
			],
			month: "2026-10",
			sharedCents: 599,
		});
		await donate(4500, "USD", new Date("2026-10-02T00:00:00Z"));
		const res = await app.request("/costs");
		expect(res.status).toBe(200);
		const costs = await getServerCosts(NOW);
		expect(costs).toMatchObject({
			available: true,
			costCents: 4000,
			forecastCents: 9000,
			goalCents: 9000,
			percent: 50,
			sharedCents: 999,
			updatedAt: "2026-10-15T06:23:00.000Z",
		});
		expect(costs.servers).toEqual([
			{
				cents: 1501,
				countryId: "SG",
				id: String(a?._id),
				name: "Titan Payload",
			},
			{ cents: 1500, countryId: "SG", id: String(b?._id), name: "Game server" },
		]);
	});

	test("an empty month raises nothing", async () => {
		const costs = await getServerCosts(NOW);
		expect(costs.raisedCents).toBe(0);
		expect(costs.available).toBe(false);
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
	test("a repeated create makes one server and shows its token once", async () => {
		const key = crypto.randomUUID();
		const body = { address: "2.2.2.2:27015", region: "SEA" };
		const [a, b] = await Promise.all([
			send("POST", "/admin/registry", body, key),
			send("POST", "/admin/registry", body, key),
		]);
		expect([a.status, b.status].sort()).toEqual([201, 409]);
		expect(await GameServerModel.countDocuments()).toBe(1);
		const replay = await send("POST", "/admin/registry", body, key);
		expect(replay.status).toBe(409);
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
		const { number, ...rest } = (await first.json()) as { number: number };
		expect(await second.json()).toEqual({ number, ...rest });
		// One request, and one conversation the player finds by its number.
		const request = await MapRequestModel.findOne().lean();
		const thread = await MapRequestThreadModel.findOne({ number }).lean();
		expect(String(request?.ticketId)).toBe(String(thread?._id));
		expect(await MapRequestModel.countDocuments()).toBe(1);
		expect(await MapRequestThreadModel.countDocuments()).toBe(1);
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
	test("queues every restock message on every enabled server as a job", async () => {
		await GameServerModel.create([
			{ address: "3.3.3.1:27015", region: "SEA" },
			{ address: "3.3.3.2:27015", region: "EU" },
			{ address: "3.3.3.3:27015", enabled: false, region: "EU" },
		]);
		expect(await broadcastRestock()).toBe(2 * RESTOCK_MESSAGES.length);
		const docs = await RconCommandModel.find({}).lean();
		expect(docs.every((d) => d.issuerJob === "website_job")).toBe(true);
	});

	test("drops yesterday's unclaimed broadcasts first (#826)", async () => {
		const gone = new mongoose.Types.ObjectId();
		const now = new Date();
		await RconCommandModel.create({
			command: RESTOCK_MESSAGES[0],
			createdAt: new Date(now.getTime() - 86_400_000),
			issuerJob: "website_job",
			serverId: gone,
		});
		expect(await broadcastRestock(now)).toBe(0);
		expect(await RconCommandModel.countDocuments()).toBe(0);
	});

	test("deleting a server drops its queued commands (#826)", async () => {
		const server = await GameServerModel.create({
			address: "3.3.3.4:27015",
			region: "SEA",
		});
		await RconCommandModel.create([
			{ command: "status", serverId: server._id },
			{ command: "sv_tags", issued: true, serverId: server._id },
		]);
		const res = await buildApp("root").request(
			`/admin/registry/${String(server._id)}`,
			{ headers: { "idempotency-key": crypto.randomUUID() }, method: "DELETE" }
		);
		expect(res.status).toBe(200);
		const left = await RconCommandModel.find({}).lean();
		expect(left.map((d) => d.command)).toEqual(["sv_tags"]);
	});
});
