// Authorization matrix: every route of the Hono app (enumerated from
// `app.routes`, method + path, so a new route is covered without editing this
// file) is probed as nine personas
//   anon · userA · userB · mod · admin · root · game (server token) ·
//   motd (in-game scoped session of an ADMIN) · native (Expo cookie + expo-origin)
// and the observed gate outcome (denied = 401/403, else passed) is compared
// with the outcome derived from the route's auth middleware (`requireUser`,
// `requireRole`, `documentAuth`, the game token check — as published in
// /api/openapi.json) and the MOTD scope allow-list. Mismatches must be listed
// in KNOWN (with a finding id) or the suite fails.
//
// Additional sweeps: CSRF on every cookie-authenticated non-GET route (foreign
// Origin, no Origin, text/plain body), the MOTD scope on every Better Auth
// endpoint, and an inventory of mutations without a rate limit.
//
// Set AUTHZ_REPORT=/path/report.json to dump the full matrix.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { PATCH_NOTES_ARCHIVED } from "@hype/contracts/release-notes";
import { write } from "bun";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";
import { KNOWN, REVIEWED_UNLIMITED } from "./reviewed";

const DB_URL = process.env.AUTHZ_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";
// One client IP per probe (failure throttles are per IP).
process.env.CLIENT_IP_HEADER = "x-real-ip";

const { mongoose, SessionModel, UserModel, ProfileModel, RateLimitModel } =
	await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
const { scopeAllows, scopeAllowsAuth, isGameServerRoute } = await import(
	"../lib/http"
);
const { rotateServerToken } = await import("../services/servers/game");
const { enableAllFlags, fullSpec } = await import("./surface");
const { createGameServer, createPersonas, refreshSessions, newKey } =
	await import("./personas");

type Personas = Awaited<ReturnType<typeof createPersonas>>;
type PersonaName = keyof Personas;

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const env = { auth, origin: ORIGIN, secret: ENV.BETTER_AUTH_SECRET };
const OBJECT_ID = "0123456789abcdef01234567";
const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const PERSONAS: PersonaName[] = [
	"anon",
	"userA",
	"userB",
	"mod",
	"admin",
	"root",
	"game",
	"motd",
	"native",
];

interface Route {
	method: string;
	/** Hono pattern, e.g. `/api/forum/threads/:id`. */
	path: string;
	/** Required role from the route's auth middleware ("-" = none). */
	role: string;
	schemes: string[];
}

type Outcome = "allow" | "deny";

interface Cell {
	actual: Outcome;
	code: string;
	expected: Outcome;
	/** The response carried X-RateLimit-Limit (a rateLimit() ran before the handler). */
	limited: boolean;
	status: number;
}

let personas: Personas;
let routes: Route[] = [];
const matrix = new Map<string, Record<string, Cell>>();
let ip = 0;

const nextIp = () => {
	ip += 1;
	return `10.66.${Math.floor(ip / 250) % 250}.${ip % 250}`;
};

function fill(path: string): string {
	const b = personas.userB;
	return path.replace(/:(\w+)(\{[^}]*\})?\??/g, (_m, name: string, re) => {
		if (re?.includes("0-9") || re?.includes("\\d")) {
			return "1";
		}
		switch (name) {
			case "steamId":
			case "steamId64":
			case "user":
				return b.steamId ?? "76561198000000000";
			case "userId":
				return b.id ?? OBJECT_ID;
			case "number":
			case "round":
			case "legacyId":
			case "week":
			case "slot":
			case "preset":
				return "1";
			case "installId":
				return "00000000-0000-4000-8000-000000000000";
			default:
				return OBJECT_ID;
		}
	});
}

async function call(
	method: string,
	url: string,
	headers: Record<string, string>,
	body: string | undefined = method === "GET" ? undefined : "{}",
	contentType = "application/json"
): Promise<{ status: number; code: string; headers: Headers }> {
	const res = await app.request(url, {
		body,
		headers: {
			"idempotency-key": newKey(),
			"x-real-ip": nextIp(),
			...(body === undefined ? {} : { "content-type": contentType }),
			...headers,
		},
		method,
		redirect: "manual",
	});
	let code = "";
	const text = await res.text();
	try {
		code =
			(JSON.parse(text) as { error?: { code?: string } }).error?.code ?? "";
	} catch {
		code = "";
	}
	return { code, headers: res.headers, status: res.status };
}

/**
 * Gate outcome: 401/403 are denials (and the trade bot API's 503 while its
 * secret is unset: nobody gets in); anything else got past the gate. A
 * feature held off by its env flag (404 FEATURE_OFF, lib/feature-gate.ts)
 * lets nobody in; it is checked at its default (off) and matches any cell.
 * 403 PATCH_NOTES_ARCHIVED (#1421) comes from the handler, after the role
 * check, so whoever gets it is past the gate.
 */
const outcomeOf = (status: number, code = ""): Outcome =>
	status === 401 ||
	(status === 403 && code !== PATCH_NOTES_ARCHIVED) ||
	code === "BOT_API_DISABLED"
		? "deny"
		: "allow";

const RANK: Record<string, number> = { admin: 2, mod: 1, root: 3, user: 0 };

/** Expected gate outcome derived from middleware metadata + MOTD scope rules. */
function expected(route: Route, p: PersonaName): Outcome {
	const persona = personas[p];
	const gameRoute = isGameServerRoute(fill(route.path));
	if (route.role === "game-server" || gameRoute) {
		// Server-token routes ignore cookies entirely.
		return route.role === "game-server" && p !== "game" ? "deny" : "allow";
	}
	if (p === "motd") {
		const skipsSession = route.path.startsWith("/api/game/v1/public/");
		if (!(skipsSession || scopeAllows(route.method, fill(route.path)))) {
			return "deny";
		}
	}
	if (route.role === "-") {
		return "allow";
	}
	const need = RANK[route.role];
	if (need === undefined) {
		// Machine-token roles (tradebot, ci, discord-api): no persona holds them.
		return "deny";
	}
	if (route.schemes.length && !route.schemes.includes("session")) {
		return "deny";
	}
	const have = persona.role === null ? -1 : (RANK[persona.role] ?? 0);
	return have >= need ? "allow" : "deny";
}

async function sessionAlive(token: string) {
	return Boolean(await SessionModel.exists({ token }));
}

beforeAll(async () => {
	await resetTestDatabase();
	// Every admin flag on, so routes behind a flag show their real gates.
	await enableAllFlags();
	await Promise.all(
		[UserModel, SessionModel, ProfileModel, RateLimitModel].map((m) => m.init())
	);
	const server = await createGameServer((id) => rotateServerToken(id));
	personas = await createPersonas(env, server.token);
	// A wishlist is for friends unless its player says otherwise (#4987). The
	// player every probe asks about shows theirs, so only the route's gate counts.
	await ProfileModel.updateOne(
		{ steamId: fill(":steamId") },
		{ $set: { "settings.wishlist": "everyone" } }
	);

	// Not /api/openapi.json, which leaves out routes behind a flag that is
	// off by default: their gates count too.
	const spec = fullSpec(app);
	const toOpenApi = (p: string) =>
		p.replace(/\/:(\w+)(\{[^}]*\})?\??/g, "/{$1}");
	const seen = new Set<string>();
	for (const r of app.routes) {
		if (
			!(METHODS.has(r.method) && r.path.startsWith("/api/")) ||
			r.path.includes("*")
		) {
			continue;
		}
		const id = `${r.method} ${r.path}`;
		if (seen.has(id)) {
			continue;
		}
		seen.add(id);
		const op = spec.paths[toOpenApi(r.path)]?.[r.method.toLowerCase()];
		routes.push({
			method: r.method,
			path: r.path,
			role: op?.["x-required-role"] ?? "-",
			schemes: (op?.security ?? []).flatMap((s) => Object.keys(s)),
		});
	}
	routes = routes.sort((a, b) =>
		`${a.path} ${a.method}`.localeCompare(`${b.path} ${b.method}`)
	);
}, 120_000);

afterAll(async () => {
	if (process.env.AUTHZ_REPORT) {
		await write(
			process.env.AUTHZ_REPORT,
			JSON.stringify(
				{
					routes: routes.map((r) => ({
						...r,
						cells: matrix.get(`${r.method} ${r.path}`),
					})),
				},
				null,
				1
			)
		);
	}
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("route inventory", () => {
	test("enumerates the whole app (every package mounted)", () => {
		const prefixes = new Set(routes.map((r) => r.path.split("/")[2]));
		for (const pkg of [
			"admin",
			"casino",
			"challenges",
			"chat",
			"coinflip",
			"commerce",
			"content",
			"core",
			"events",
			"forum",
			"game",
			"inventory",
			"jobs",
			"market",
			"progression",
			"servers",
			"social",
			"stats",
			"support",
			"tradebot",
			"workshop",
		]) {
			expect(prefixes.has(pkg)).toBe(true);
		}
		expect(routes.length).toBeGreaterThan(500);
	});
});

const packageOf = (path: string) => path.split("/")[2] ?? "";
/**
 * Packages (`/api/<pkg>/…`) known when the tests are collected: one matrix
 * test each, so a slow or failing package is visible on its own and
 * --shard can split the matrix (`routes` is filled in beforeAll).
 */
const PACKAGES = [
	...new Set(
		app.routes
			.filter((r) => r.path.startsWith("/api/") && !r.path.includes("*"))
			.map((r) => packageOf(r.path))
	),
].sort();

async function probe(route: Route, url: string, p: PersonaName) {
	const res = await call(route.method, url, personas[p].headers());
	return {
		actual: outcomeOf(res.status, res.code),
		code: res.code,
		expected: expected(route, p),
		limited: res.headers.has("x-ratelimit-limit"),
		status: res.status,
	} satisfies Cell;
}

describe("gate matrix", () => {
	for (const pkg of PACKAGES) {
		test(`every /api/${pkg} route × persona matches its middleware`, async () => {
			const mismatches: string[] = [];
			for (const route of routes.filter((r) => packageOf(r.path) === pkg)) {
				const url = fill(route.path);
				// Reads are probed for every persona at once; mutations one persona
				// at a time (ordering, rate limits) with a session refresh after.
				const cells =
					route.method === "GET"
						? // biome-ignore lint/performance/noAwaitInLoops: one route at a time (rate limits, ordering)
							await Promise.all(PERSONAS.map((p) => probe(route, url, p)))
						: await PERSONAS.reduce<Promise<Cell[]>>(
								async (done, p) => [
									...(await done),
									await probe(route, url, p),
								],
								Promise.resolve([])
							);
				const row: Record<string, Cell> = {};
				for (const [i, p] of PERSONAS.entries()) {
					const cell = cells[i] as Cell;
					row[p] = cell;
					const key = `${p} ${route.method} ${route.path}`;
					const off = cell.code === "FEATURE_OFF";
					if (cell.actual !== cell.expected && !off && !KNOWN[key]) {
						mismatches.push(
							`${key}: expected ${cell.expected}, got ${cell.status} ${cell.code}`
						);
					}
				}
				matrix.set(`${route.method} ${route.path}`, row);
				if (route.method !== "GET") {
					await refreshSessions(env, personas, sessionAlive);
				}
			}
			expect(mismatches).toEqual([]);
		}, 300_000);
	}

	test("user-level mutations carry a rate limit (or are listed as reviewed)", () => {
		const unlimited = routes
			.filter(
				(r) =>
					r.method !== "GET" &&
					(r.role === "user" || r.role === "-") &&
					!isGameServerRoute(fill(r.path))
			)
			.filter((r) => {
				const row = matrix.get(`${r.method} ${r.path}`);
				// Held off by a feature flag: nobody reaches it, limited or not.
				const off = row?.userA?.code === "FEATURE_OFF";
				return !(off || row?.userA?.limited || row?.anon?.limited);
			})
			.map((r) => `${r.method} ${r.path}`)
			.filter((id) => !REVIEWED_UNLIMITED[id]);
		expect(unlimited).toEqual([]);
	});
});

describe("CSRF on cookie-authenticated mutations", () => {
	test("foreign Origin, missing Origin and text/plain are refused on every non-GET route", async () => {
		const failures: string[] = [];
		const a = personas.userA;
		for (const route of routes) {
			const url = fill(route.path);
			if (route.method === "GET" || isGameServerRoute(url)) {
				continue;
			}
			const cookie = a.headers().cookie ?? "";
			const probes: [string, Record<string, string>, string, number][] = [
				[
					"foreign origin",
					{ cookie, origin: "https://evil.example" },
					"application/json",
					403,
				],
				["no origin", { cookie }, "application/json", 403],
				[
					"foreign referer",
					{ cookie, referer: "https://evil.example/page" },
					"application/json",
					403,
				],
				["text/plain", { cookie, origin: ORIGIN }, "text/plain", 415],
			];
			for (const [label, headers, type, want] of probes) {
				// biome-ignore lint/performance/noAwaitInLoops: probes run sequentially (session refresh, rate limits, ordering)
				const res = await call(route.method, url, headers, "{}", type);
				if (res.status !== want) {
					failures.push(
						`${route.method} ${route.path} [${label}] → ${res.status} ${res.code}`
					);
				}
			}
		}
		expect(failures).toEqual([]);
	}, 600_000);
});

/** Better Auth endpoints (`auth.api`), served under /api/auth by the app. */
function authEndpoints() {
	return Object.values(auth.api as Record<string, unknown>).flatMap((fn) => {
		const e = fn as {
			options?: { method?: string | string[] };
			path?: string;
		} | null;
		if (!e?.path) {
			return [];
		}
		const methods = Array.isArray(e.options?.method)
			? e.options.method
			: [e.options?.method ?? "GET"];
		return methods
			.filter((m) => m === "GET" || m === "POST")
			.map((method) => ({
				method,
				path: `/api/auth${e.path?.replace(/:(\w+)/g, "x")}`,
			}));
	});
}

describe("MOTD scope on Better Auth", () => {
	test("a scoped session reaches only get-session, sign-out and the Steam sign-in", async () => {
		const leaks: string[] = [];
		for (const ep of authEndpoints()) {
			if (ep.path.endsWith("/sign-out")) {
				continue; // would end the probe session
			}
			// biome-ignore lint/performance/noAwaitInLoops: probes run sequentially (session refresh, rate limits, ordering)
			const res = await call(
				ep.method,
				ep.path,
				personas.motd.headers(),
				ep.method === "GET" ? undefined : "{}"
			);
			const allowed = scopeAllowsAuth(ep.path);
			// /api/auth/admin/* and the expo authorization proxy answer 404 for
			// everyone before the scope check (blocked in app.ts).
			const denied =
				(res.status === 403 && res.code === "SCOPE") ||
				((ep.path.startsWith("/api/auth/admin/") ||
					ep.path === "/api/auth/expo-authorization-proxy") &&
					res.status === 404);
			if (!(allowed || denied)) {
				leaks.push(`${ep.method} ${ep.path} → ${res.status} ${res.code}`);
			}
		}
		expect(leaks).toEqual([]);
	}, 120_000);

	test("get-session reports the scope and never the staff role", async () => {
		const res = await app.request("/api/auth/get-session", {
			headers: personas.motd.headers(),
		});
		const body = (await res.json()) as {
			session?: { scope?: string };
			user?: { role?: string };
		};
		expect(body.session?.scope).toBe("game-motd");
		// The MOTD persona is an admin underneath (#1507).
		expect(body.user?.role).toBe("user");
	});
});
