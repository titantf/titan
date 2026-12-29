// Every player route has an in-game decision (#1561): the walk reads the whole
// app from its router and API description, so a new route a player can call
// fails here until it is added to one list of lib/in-game (reads.ts, writes.ts,
// refused-reads.ts, refused-writes.ts). Unsure? WRITES_UNDECIDED or READS_NEED_STEAM.
import { describe, expect, test } from "bun:test";

import { loadTestApp } from "../../testing/test-app";

const { app } = await loadTestApp();
const { fullSpec } = await import("../../authz/surface");
const { isGameServerRoute, isSessionFreeRead, scopeAllows, scopeAllowsAuth } =
	await import("../session-reads");
const { IN_GAME_DECISIONS, inGameDecision } = await import("./decision");

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const PARAM_RE = /:(\w+)(\{[^}]*\})?\??/g;

/** "/:id{[0-9]+}" → "/:id", the way the lists write a route. */
const plain = (path: string) => path.replace(PARAM_RE, ":$1");
/** Parameters are called the same whatever their name. */
const shape = (entry: string) => entry.replace(PARAM_RE, ":x");
/** A path a request could have. */
const filled = (path: string) => path.replace(PARAM_RE, "sample-1");

interface Route {
	/** "GET /api/guilds/:tag" */
	entry: string;
	method: string;
	path: string;
	role: string;
}

/** Every API route with its required role ("-" for none). */
function walk(): Route[] {
	const spec = fullSpec(app);
	const routes = new Map<string, Route>();
	for (const { method, path } of app.routes) {
		if (
			!(METHODS.has(method) && path.startsWith("/api/")) ||
			path.includes("*")
		) {
			continue;
		}
		const documented = path.replace(PARAM_RE, "{$1}");
		const op = spec.paths[documented]?.[method.toLowerCase()];
		const entry = `${method} ${plain(path)}`;
		routes.set(entry, {
			entry,
			method,
			path: plain(path),
			role: op?.["x-required-role"] ?? "-",
		});
	}
	return [...routes.values()];
}

/** Routes the lists do not cover, each with its own rule. */
const elsewhere = (r: Route): boolean =>
	// Better Auth: scopeAllowsAuth, checked in app.ts.
	r.path.startsWith("/api/auth/") ||
	// The server token's routes and the landing that makes the in-game session.
	isGameServerRoute(r.path) ||
	r.path.startsWith("/api/game/v1/public/") ||
	// Public reads never load the session.
	isSessionFreeRead(r.method, filled(r.path));

const routes = walk();
const isPlayers = (r: Route) => r.role === "user" || r.role === "-";
const playerRoutes = routes.filter((r) => isPlayers(r) && !elsewhere(r));
const listed = new Map(
	IN_GAME_DECISIONS.map(([entry, decision]) => [shape(entry), decision])
);

describe("in-game decisions", () => {
	test("the walk sees the player routes", () => {
		expect(playerRoutes.length).toBeGreaterThan(600);
	});

	test("every player route has a decision", () => {
		const missing = playerRoutes
			.map((r) => r.entry)
			.filter((entry) => !listed.has(shape(entry)));
		// Add each to one list in lib/in-game; undecided means refused in game.
		expect(missing).toEqual([]);
	});

	test("every entry is a player route, once", () => {
		const known = new Set(playerRoutes.map((r) => shape(r.entry)));
		const entries = IN_GAME_DECISIONS.map(([entry]) => entry);
		expect(entries.filter((entry) => !known.has(shape(entry)))).toEqual([]);
		expect(entries.length).toBe(listed.size);
	});

	test("a request gets the decision its route has", () => {
		const wrong: string[] = [];
		for (const r of playerRoutes) {
			const want = listed.get(shape(r.entry)) ?? null;
			const got = inGameDecision(r.method, filled(r.path));
			if (got !== want) {
				wrong.push(`${r.entry}: ${got}, listed as ${want}`);
			}
		}
		expect(wrong).toEqual([]);
	});

	test("no staff or machine route is let in", () => {
		const open = routes
			.filter((r) => !(isPlayers(r) || isGameServerRoute(r.path)))
			.filter((r) => scopeAllows(r.method, filled(r.path)))
			.map((r) => r.entry);
		expect(open).toEqual([]);
	});

	test("an unknown path or method is refused", () => {
		expect(scopeAllows("GET", "/api/core/not-a-route")).toBe(false);
		expect(scopeAllows("DELETE", "/api/core/me")).toBe(false);
		expect(scopeAllows("GET", "/api/core/me/")).toBe(false);
		expect(scopeAllows("GET", "/api/guilds/")).toBe(false);
		expect(scopeAllows("HEAD", "/api/core/me")).toBe(true);
	});
});

/** The owner's list (#1561): these stay behind the normal Steam sign-in. */
const NEED_STEAM: Record<string, string[]> = {
	"account and security": [
		"GET /api/core/account",
		"POST /api/core/account/deletion",
		"POST /api/core/account/export",
		"GET /api/core/sessions",
		"DELETE /api/core/sessions/:id",
		"POST /api/core/sessions/revoke-others",
		"POST /api/core/settings/trade-secret",
	],
	"account linking": [
		"GET /api/core/settings/connections",
		"DELETE /api/core/settings/connections/:provider",
		"POST /api/core/settings/email/verify",
	],
	"payment and real money": [
		"GET /api/commerce/billing",
		"POST /api/commerce/checkout",
		"POST /api/commerce/exchange/tf2",
		"POST /api/commerce/exchange/withdraw",
		"POST /api/commerce/exchange/withdraw-items",
		"POST /api/support/startups/orders",
		"POST /api/tradebot/orders",
	],
	"trades, gifts and transfers": [
		"POST /api/market/trades",
		"POST /api/market/trades/:id/accept",
		"POST /api/market/posts/:id/offers",
		"GET /api/market/trades/url",
		"GET /api/market/trades/steam/:steamId",
		"POST /api/commerce/gifts/giftcard",
		"POST /api/commerce/gifts/plus",
		"POST /api/commerce/wishlist/players/:steamId/gifts",
		"POST /api/birthday-gifts",
		"PUT /api/secret-santa/gift",
		"POST /api/guilds/:tag/transfer",
	],
	selling: [
		"POST /api/market/listings",
		"POST /api/market/orders/sell",
		"POST /api/market/mysteryboxes",
		"POST /api/commerce/exchange/sell",
		"PUT /api/commerce/exchange/auto",
		"POST /api/inventory/items/:id/sell",
		"POST /api/tf2/trading/listings",
	],
};

/** Everyday pages and actions the issue names. */
const WORK_IN_GAME = [
	"GET /api/commerce/plus",
	"GET /api/core/home",
	"GET /api/core/settings",
	"GET /api/inventory/loadout",
	"GET /api/inventory/loadout/presets",
	"GET /api/guilds/me",
	"GET /api/progression/hub",
	"POST /api/progression/dailies/:task/claim",
	"PUT /api/inventory/loadout/:preset/:slot",
	"POST /api/inventory/loadout/presets",
	"PUT /api/progression/tracking/:kind/:id",
	"POST /api/casino/giveaways/:id/join",
	"PATCH /api/core/player-settings",
	"POST /api/social/posts",
	"PUT /api/forum/comments/:id/reactions",
	"PUT /api/forum/threads/:id/reactions",
	"PUT /api/workshop/submissions/:id/vote",
];

describe("the owner's decision (#1561)", () => {
	for (const [group, entries] of Object.entries(NEED_STEAM)) {
		test(`${group}: needs the Steam sign-in`, () => {
			for (const entry of entries) {
				const [method = "", path = ""] = entry.split(" ");
				expect(`${entry} ${listed.has(shape(entry))}`).toBe(`${entry} true`);
				expect(`${entry} ${scopeAllows(method, filled(path))}`).toBe(
					`${entry} false`
				);
			}
		});
	}

	test("everyday pages and actions work", () => {
		for (const entry of WORK_IN_GAME) {
			const [method = "", path = ""] = entry.split(" ");
			expect(`${entry} ${scopeAllows(method, filled(path))}`).toBe(
				`${entry} true`
			);
		}
	});

	test("the normal Steam sign-in opens from the game, linking does not", () => {
		expect(scopeAllowsAuth("/api/auth/steam/sign-in")).toBe(true);
		expect(scopeAllowsAuth("/api/auth/steam/callback")).toBe(true);
		for (const path of [
			"/api/auth/link-social",
			"/api/auth/oauth2/link",
			"/api/auth/callback/discord",
			"/api/auth/unlink-account",
			"/api/auth/update-user",
			"/api/auth/steam/exchange",
			"/api/auth/launcher/web-code",
		]) {
			expect(`${path} ${scopeAllowsAuth(path)}`).toBe(`${path} false`);
		}
	});
});
