// Root-only server admin routes refuse an admin session (and pass for root),
// the chat commands and the map library are admin tools, map requests a
// moderator queue, and the registry list never exposes the plugin token hash.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Hono as HonoType } from "hono";

import type { AppEnv } from "../../../lib/http";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";

const DB_URL =
	process.env.TEST_DATABASE_URL_SERVERS_ADMIN_ROLES ?? SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const { GameServerModel, mongoose } = await import("@hype/db");
const { Hono } = await import("hono");
const { onError } = await import("../../../lib/http");
const { adminRoutes } = await import("../admin");
const { rotateServerToken } = await import("../../../services/servers/game");

const USER_ID = new mongoose.Types.ObjectId();

function buildApp(role: string): HonoType<AppEnv> {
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
			steamId: "76561198000004321",
			userId: USER_ID,
		} as unknown as NonNullable<AppEnv["Variables"]["profile"]>);
		await next();
	});
	app.route("/admin", adminRoutes);
	app.onError(onError);
	return app;
}

const send = (
	app: HonoType<AppEnv>,
	method: string,
	path: string,
	body?: unknown
) =>
	app.request(path, {
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		headers: {
			"content-type": "application/json",
			"idempotency-key": crypto.randomUUID(),
		},
		method,
	});

let serverId = "";
const someId = String(new mongoose.Types.ObjectId());

/** Every requireRole("root") route under /api/servers/admin. */
const ROOT_ROUTES = (): [string, string, unknown?][] => [
	["DELETE", `/admin/registry/${serverId}`],
	["GET", "/admin/config"],
	["PUT", "/admin/config", {}],
	["GET", "/admin/version"],
	["PUT", "/admin/version", {}],
];

/**
 * Content tools staff manage: the chat command list and the map library are
 * requireRole("admin") (they were root-only; every change is in the staff log).
 */
const ADMIN_CONTENT_ROUTES: [string, string, unknown?][] = [
	["POST", "/admin/commands/bulk", {}],
	["POST", "/admin/commands", {}],
	["PATCH", `/admin/commands/${someId}`, {}],
	["DELETE", `/admin/commands/${someId}`],
	["POST", "/admin/maps/bulk", {}],
	["PATCH", `/admin/maps/${someId}`, {}],
	["DELETE", `/admin/maps/${someId}`],
];

/** Map requests are a moderator queue. */
const MOD_ROUTES: [string, string, unknown?][] = [
	["GET", "/admin/map-requests"],
	["PATCH", `/admin/map-requests/${someId}`, {}],
];

beforeAll(async () => {
	if (mongoose.connection.readyState === 0) {
		await mongoose.connect(DB_URL);
	}
	await mongoose.connection.asPromise();
	await resetTestDatabase();
	await GameServerModel.init();
	const doc = await GameServerModel.create({
		address: "203.0.113.7:27015",
		alias: "Roles test",
		region: "EU",
	});
	serverId = String(doc._id);
	expect(await rotateServerToken(doc._id)).toBeTruthy();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("root-only server admin routes", () => {
	for (const role of ["user", "mod", "admin"]) {
		// biome-ignore lint/suspicious/noLoopFunc: test bodies run after the beforeAll hook sets serverId; they must read its current value
		test(`${role} → 403 on every root route; nothing deleted`, async () => {
			const app = buildApp(role);
			for (const [method, path, body] of ROOT_ROUTES()) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
				const res = await send(app, method, path, body);
				expect({ method, path, status: res.status }).toEqual({
					method,
					path,
					status: 403,
				});
			}
			expect(await GameServerModel.exists({ _id: serverId })).toBeTruthy();
		});
	}

	test("root passes the role gate on every root route", async () => {
		const app = buildApp("root");
		// The delete runs last so the other routes see the server.
		const routes = ROOT_ROUTES();
		routes.push(routes.shift() as [string, string]);
		for (const [method, path, body] of routes) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			const res = await send(app, method, path, body);
			expect([401, 403]).not.toContain(res.status);
		}
		expect(await GameServerModel.exists({ _id: serverId })).toBeNull();
	});
});

describe("commands and map library: admin and up", () => {
	for (const role of ["user", "mod"]) {
		test(`${role} → 403 on every write`, async () => {
			const app = buildApp(role);
			for (const [method, path, body] of ADMIN_CONTENT_ROUTES) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
				const res = await send(app, method, path, body);
				expect({ method, path, status: res.status }).toEqual({
					method,
					path,
					status: 403,
				});
			}
		});
	}

	for (const role of ["admin", "root"]) {
		test(`${role} passes the role gate`, async () => {
			const app = buildApp(role);
			for (const [method, path, body] of ADMIN_CONTENT_ROUTES) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
				const res = await send(app, method, path, body);
				// Empty bodies and unknown ids: 400 or 404, never a role refusal.
				expect({
					method,
					path,
					refused: [401, 403].includes(res.status),
				}).toEqual({ method, path, refused: false });
			}
		});
	}
});

describe("map requests: mod and up", () => {
	test("user → 403", async () => {
		const app = buildApp("user");
		for (const [method, path, body] of MOD_ROUTES) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			const res = await send(app, method, path, body);
			expect({ method, path, status: res.status }).toEqual({
				method,
				path,
				status: 403,
			});
		}
	});

	for (const role of ["mod", "admin", "root"]) {
		test(`${role} passes the role gate`, async () => {
			const app = buildApp(role);
			for (const [method, path, body] of MOD_ROUTES) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
				const res = await send(app, method, path, body);
				expect({
					method,
					path,
					refused: [401, 403].includes(res.status),
				}).toEqual({ method, path, refused: false });
			}
		});
	}
});

describe("GET /admin/registry", () => {
	test("admins see hasToken but never apiKeyHash; mods are refused", async () => {
		const doc = await GameServerModel.create({
			address: "203.0.113.8:27015",
			alias: "Listed",
			region: "EU",
		});
		await rotateServerToken(doc._id);
		await GameServerModel.create({
			address: "203.0.113.9:27015",
			alias: "No token",
			region: "EU",
		});
		const res = await send(buildApp("admin"), "GET", "/admin/registry");
		expect(res.status).toBe(200);
		const raw = await res.text();
		expect(raw).not.toContain("apiKeyHash");
		const stored = await GameServerModel.findById(doc._id)
			.select("+apiKeyHash")
			.lean<{ apiKeyHash?: string }>();
		expect(stored?.apiKeyHash).toBeTruthy();
		expect(raw).not.toContain(stored?.apiKeyHash as string);
		const { items } = JSON.parse(raw) as {
			items: { address: string; hasToken: boolean }[];
		};
		expect(
			Object.fromEntries(items.map((i) => [i.address, i.hasToken]))
		).toEqual({
			"203.0.113.8:27015": true,
			"203.0.113.9:27015": false,
		});
		expect((await send(buildApp("mod"), "GET", "/admin/registry")).status).toBe(
			403
		);
	});
});

describe("PATCH /admin/registry/:id pingUrl", () => {
	test("saves an https titan.tf ping point in normal form, refuses others, clears with empty", async () => {
		const doc = await GameServerModel.create({
			address: "203.0.113.20:27015",
			alias: "Ping",
			region: "SEA",
		});
		const path = `/admin/registry/${String(doc._id)}`;
		const app = buildApp("admin");

		const ok = await send(app, "PATCH", path, {
			pingUrl: " https://PING-SG1.titan.tf ",
		});
		expect(ok.status).toBe(200);
		expect(((await ok.json()) as { pingUrl: string }).pingUrl).toBe(
			"https://ping-sg1.titan.tf/"
		);

		const refused = await Promise.all(
			[
				"http://ping-sg1.titan.tf/",
				"https://sin-speed.hetzner.com/",
				"https://user:pw@ping-sg1.titan.tf/",
			].map((bad) => send(app, "PATCH", path, { pingUrl: bad }))
		);
		expect(refused.map((r) => r.status)).toEqual([400, 400, 400]);
		const kept = await GameServerModel.findById(doc._id).lean();
		expect(kept?.pingUrl).toBe("https://ping-sg1.titan.tf/");

		const cleared = await send(app, "PATCH", path, { pingUrl: "" });
		expect(cleared.status).toBe(200);
		expect((await GameServerModel.findById(doc._id).lean())?.pingUrl).toBe("");
	});
});

describe("PATCH /admin/registry/:id partial edits", () => {
	test("a field the request leaves out keeps its stored value", async () => {
		const doc = await GameServerModel.create({
			address: "203.0.113.21:27015",
			alias: "keep.titan.tf:27015",
			featured: true,
			host: "OVH",
			pingUrl: "https://ping-sg1.titan.tf/",
			region: "SEA",
			tags: ["mvm"],
		});
		const res = await send(
			buildApp("admin"),
			"PATCH",
			`/admin/registry/${String(doc._id)}`,
			{ enabled: false }
		);
		expect(res.status).toBe(200);
		const after = await GameServerModel.findById(doc._id).lean();
		expect(after?.enabled).toBe(false);
		expect(after?.alias).toBe("keep.titan.tf:27015");
		expect(after?.featured).toBe(true);
		expect(after?.host).toBe("OVH");
		expect(after?.pingUrl).toBe("https://ping-sg1.titan.tf/");
		expect(after?.tags).toEqual(["mvm"]);
	});
});
