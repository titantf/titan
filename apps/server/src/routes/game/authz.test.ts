// Authorization harness for the game surfaces: every operation the OpenAPI
// document lists under /api/game/v1 and the legacy /api/servers/game alias is
// enumerated (a new game route is covered without editing this file) and
// probed as
//   - nobody (no token, no cookie),
//   - an unknown server token (another deployment's, or revoked),
//   - a signed-in user and a signed-in admin (cookie, no token),
//   - a suspended server's token,
// and the per-server scoping is checked with a second, valid server token
// ("foreign" server): it never sees or acknowledges the first server's RCON
// commands, cannot post through its install, read its players' private
// sections or mint their MOTD links. Staff routes refuse server tokens.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";

import { GameServerModel, RconCommandModel, UserModel } from "@hype/db";

// One client IP per probe (the token-failure throttle is per IP and minute).
process.env.CLIENT_IP_HEADER = "x-real-ip";

const { clearGameDb, setupGameTests } = await import(
	"../../services/game/testing/setup"
);
const { createSimServer } = await import("../../services/game/testing/sim");

const app = await setupGameTests();
const { ENV } = await import("../../env.server");
const { auth } = await import("../../services");
const { queueRconCommand } = await import("../../services/servers/game");

const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const PLAYER = "76561198000004321";
const OBJECT_ID = "0123456789abcdef01234567";
const UUID = "00000000-0000-4000-8000-000000000000";
/** Well-formed (`gs_` + 43 base64url chars) but issued by nobody. */
const UNKNOWN_TOKEN = `gs_${"x".repeat(43)}`;

interface Operation {
	security?: Record<string, unknown>[];
	"x-required-role"?: string;
}
interface Spec {
	paths: Record<string, Record<string, Operation>>;
}

interface Probe {
	method: string;
	op: Operation;
	/** OpenAPI path, e.g. `/api/game/v1/players/{steamId64}/snapshot`. */
	path: string;
	/** Concrete URL (path params filled in). */
	url: string;
}

const GAME_PREFIXES = ["/api/game/v1/", "/api/servers/game/"];

const fill = (path: string) =>
	path
		.replace("{steamId64}", PLAYER)
		.replace("{installId}", UUID)
		.replace(/\{[^}]+\}/gu, OBJECT_ID);

let probes: Probe[] = [];
let ipCounter = 0;

async function call(
	probe: Pick<Probe, "method" | "url">,
	headers: Record<string, string> = {}
): Promise<Response> {
	ipCounter += 1;
	const hasBody = probe.method !== "GET";
	return await app.request(probe.url, {
		body: hasBody ? "{}" : undefined,
		headers: {
			origin: ORIGIN,
			"x-real-ip": `10.9.${Math.floor(ipCounter / 250) % 250}.${ipCounter % 250}`,
			...(hasBody ? { "content-type": "application/json" } : {}),
			...headers,
		},
		method: probe.method,
		redirect: "manual",
	});
}

async function sessionCookie(steamId: string, role: string): Promise<string> {
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `authz ${role}`,
			role,
		},
		{ method: "admin" }
	);
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`;
}

const kind = (probe: Probe) => {
	if (probe.path.startsWith("/api/game/v1/admin/")) {
		return "staff";
	}
	if (probe.path.startsWith("/api/game/v1/public/")) {
		return "public";
	}
	return "server";
};

beforeAll(async () => {
	const spec = (await (await app.request("/api/openapi.json")).json()) as Spec;
	probes = Object.entries(spec.paths)
		.filter(([path]) => GAME_PREFIXES.some((p) => path.startsWith(p)))
		.flatMap(([path, methods]) =>
			Object.entries(methods).map(([method, op]) => ({
				method: method.toUpperCase(),
				op,
				path,
				url: fill(path),
			}))
		);
}, 120_000);

let userCookie = "";
let adminCookie = "";

beforeEach(async () => {
	await clearGameDb();
	await UserModel.init();
	userCookie = await sessionCookie("76561198000000901", "user");
	adminCookie = await sessionCookie("76561198000000902", "admin");
});

describe("game route inventory", () => {
	test("the harness sees the game surfaces", () => {
		const paths = new Set(probes.map((p) => `${p.method} ${p.path}`));
		for (const expected of [
			"POST /api/game/v1/events:batch",
			"GET /api/game/v1/bootstrap",
			"GET /api/game/v1/players/{steamId64}/snapshot",
			"POST /api/game/v1/heartbeat",
			"GET /api/game/v1/admin/events",
			"GET /api/game/v1/public/motd/{token}",
			"POST /api/servers/game/heartbeat",
		]) {
			expect(paths).toContain(expected);
		}
		expect(probes.length).toBeGreaterThan(40);
	});

	test("every game operation declares its auth: server token, admin session or public", () => {
		const wrong: string[] = [];
		for (const probe of probes) {
			const security = JSON.stringify(probe.op.security ?? null);
			const ok = {
				public: security === "null",
				server:
					security === JSON.stringify([{ gameServer: [] }]) &&
					probe.op["x-required-role"] === "game-server",
				staff:
					security === JSON.stringify([{ session: [] }]) &&
					probe.op["x-required-role"] === "admin",
			}[kind(probe)];
			if (!ok) {
				wrong.push(`${probe.method} ${probe.path} ${security}`);
			}
		}
		expect(wrong).toEqual([]);
	});
});

describe("server-token routes", () => {
	const serverProbes = () => probes.filter((p) => kind(p) === "server");

	test("no token, an unknown token, a user or an admin cookie → 401", async () => {
		const leaks: string[] = [];
		for (const probe of serverProbes()) {
			for (const [who, headers] of [
				["nobody", {}],
				["unknown token", { authorization: `Bearer ${UNKNOWN_TOKEN}` }],
				["user cookie", { cookie: userCookie }],
				["admin cookie", { cookie: adminCookie }],
				["cookie as bearer", { authorization: `Bearer ${userCookie}` }],
			] as const) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential keeps the limits quiet
				const res = await call(probe, headers);
				if (res.status !== 401) {
					leaks.push(`${who}: ${probe.method} ${probe.path} → ${res.status}`);
				}
			}
		}
		expect(leaks).toEqual([]);
	}, 120_000);

	test("a suspended server's token → 403 SUSPENDED everywhere", async () => {
		const sim = await createSimServer(app);
		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ $set: { suspendedAt: new Date(), suspendReason: "authz test" } }
		);
		const leaks: string[] = [];
		for (const probe of serverProbes()) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential keeps the limits quiet
			const res = await call(probe, { authorization: `Bearer ${sim.token}` });
			const code =
				res.status === 403
					? ((await res.json()) as { error?: { code?: string } }).error?.code
					: null;
			if (code !== "SUSPENDED") {
				leaks.push(`${probe.method} ${probe.path} → ${res.status}`);
			}
		}
		expect(leaks).toEqual([]);
	}, 120_000);

	test("a valid token passes auth on every route (no 401/403 from the guard)", async () => {
		const sim = await createSimServer(app, { trust: "official" });
		const refused: string[] = [];
		for (const probe of serverProbes()) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential keeps the limits quiet
			const res = await call(probe, { authorization: `Bearer ${sim.token}` });
			if (res.status === 401) {
				refused.push(`${probe.method} ${probe.path} → ${res.status}`);
			}
		}
		expect(refused).toEqual([]);
	}, 120_000);
});

describe("a foreign server's valid token", () => {
	test("never claims or acknowledges another server's RCON commands", async () => {
		const own = await createSimServer(app, { trust: "official" });
		const foreign = await createSimServer(app, { trust: "official" });
		const command = await queueRconCommand({
			command: "sm_kick #1",
			serverId: own.serverId,
		});
		const claimedByForeign = await foreign.request("GET", "/rcon");
		expect(claimedByForeign.status).toBe(200);
		expect(
			((await claimedByForeign.json()) as { items: unknown[] }).items
		).toEqual([]);
		const legacyClaim = await call(
			{ method: "POST", url: "/api/servers/game/rcon/claim" },
			{ authorization: `Bearer ${foreign.token}` }
		);
		expect(
			((await legacyClaim.json()) as { items?: unknown[] }).items ?? []
		).toEqual([]);

		const claimed = (await (await own.request("GET", "/rcon")).json()) as {
			items: { id: string }[];
		};
		expect(claimed.items.map((i) => i.id)).toEqual([String(command._id)]);
		const foreignAck = await foreign.request("POST", `/rcon/${command._id}`, {
			response: "pwned",
		});
		expect(foreignAck.status).toBe(404);
		expect(
			(await RconCommandModel.findById(command._id).lean())?.response ?? null
		).toBeNull();
		const ownAck = await own.request("POST", `/rcon/${command._id}`, {
			response: "kicked",
		});
		expect(ownAck.status).toBe(200);
	});

	test("cannot post batches through another server's install", async () => {
		const own = await createSimServer(app, { trust: "official" });
		const foreign = await createSimServer(app, { trust: "official" });
		own.connect(PLAYER);
		await own.flush();
		// The foreign server posts with the same install id (a copied SQLite file).
		const copy = own.cloneInstall();
		copy.token = foreign.token;
		copy.connect("76561198000000003");
		const res = await copy.request(
			"POST",
			"/events:batch",
			copy.batchBody(copy.outbox)
		);
		expect(res.status).toBe(409);
		const body = (await res.json()) as { error: { code: string } };
		expect(body.error.code).toBe("INSTALL_BOUND");
	});

	test("cannot read a player's private sections or mint their MOTD link", async () => {
		const own = await createSimServer(app, { trust: "official" });
		const foreign = await createSimServer(app, { trust: "official" });
		own.connect(PLAYER);
		await own.flush();
		await own.heartbeat();

		const notPresent = (body: Record<string, unknown> | null) =>
			Object.entries((body?.sections ?? {}) as Record<string, unknown>)
				.filter(
					([, section]) =>
						(section as { error?: unknown } | null)?.error === "NOT_PRESENT"
				)
				.map(([name]) => name);
		const fromForeign = await foreign.snapshot(PLAYER);
		expect(fromForeign.status).toBe(200);
		expect(notPresent(fromForeign.body).length).toBeGreaterThan(0);
		const fromOwn = await own.snapshot(PLAYER);
		expect(notPresent(fromOwn.body)).toEqual([]);

		const foreignLink = await foreign.request(
			"POST",
			`/players/${PLAYER}/motd-token`,
			{}
		);
		expect(foreignLink.status).toBe(404);
		const ownLink = await own.request(
			"POST",
			`/players/${PLAYER}/motd-token`,
			{}
		);
		expect(ownLink.status).toBe(200);
	});
});

describe("staff routes (/api/game/v1/admin)", () => {
	const staffProbes = () => probes.filter((p) => kind(p) === "staff");

	test("nobody and server tokens → 401, a user → 403, an admin passes", async () => {
		const sim = await createSimServer(app, { trust: "official" });
		const wrong: string[] = [];
		for (const probe of staffProbes()) {
			for (const [who, headers, ok] of [
				["nobody", {}, (s: number) => s === 401],
				[
					"server token",
					{ authorization: `Bearer ${sim.token}` },
					(s: number) => s === 401,
				],
				["user", { cookie: userCookie }, (s: number) => s === 403],
				[
					"admin",
					{ cookie: adminCookie },
					(s: number) => s !== 401 && s !== 403,
				],
			] as const) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential keeps the limits quiet
				const res = await call(probe, headers);
				if (!ok(res.status)) {
					wrong.push(`${who}: ${probe.method} ${probe.path} → ${res.status}`);
				}
			}
		}
		expect(staffProbes().length).toBeGreaterThan(3);
		expect(wrong).toEqual([]);
	}, 120_000);
});

describe("public routes (/api/game/v1/public)", () => {
	test("answer without credentials (never 401)", async () => {
		for (const probe of probes.filter((p) => kind(p) === "public")) {
			// biome-ignore lint/performance/noAwaitInLoops: few public routes
			const res = await call(probe);
			expect(res.status).not.toBe(401);
		}
	});
});
