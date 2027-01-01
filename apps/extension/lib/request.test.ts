import { describe, expect, test } from "bun:test";
import { CLIENT_HEADER } from "@hype/contracts/client";
import { isValidRequestId } from "@hype/contracts/request-id";
import { badgeText } from "./format";
import { loadPopupData, topServers } from "./popup-data";

import { ApiError, createApiClient } from "./request";
import type { ServerView } from "./types";

type Route = (url: URL) => { status: number; body?: unknown };

function fakeFetch(route: Route) {
	const calls: { headers: Headers; init?: RequestInit; url: URL }[] = [];
	const impl = ((input: RequestInfo | URL, init?: RequestInit) => {
		const url = new URL(String(input));
		calls.push({ headers: new Headers(init?.headers), init, url });
		const { body, status } = route(url);
		return Promise.resolve(
			new Response(body === undefined ? "" : JSON.stringify(body), {
				headers: { "content-type": "application/json" },
				status,
			})
		);
	}) as typeof fetch;
	return { calls, impl };
}

const client = (route: Route) => {
	const f = fakeFetch(route);
	const api = createApiClient({
		fetch: f.impl,
		headers: { [CLIENT_HEADER]: "extension/0.1.0" },
		siteOrigin: "https://titan.example",
	});
	return { api, calls: f.calls };
};

describe("createApiClient", () => {
	test("sends the session cookie and client header to the site origin", async () => {
		const { api, calls } = client(() => ({ body: { ok: 1 }, status: 200 }));
		expect(await api.get("/api/servers")).toEqual({ ok: 1 });
		expect(calls[0]?.url.href).toBe("https://titan.example/api/servers");
		expect(calls[0]?.init?.credentials).toBe("include");
		expect(calls[0]?.headers.get(CLIENT_HEADER)).toBe("extension/0.1.0");
	});

	test("each request carries its own X-Request-Id", async () => {
		const { api, calls } = client(() => ({ body: {}, status: 200 }));
		await api.get("/api/a");
		await api.get("/api/b");
		const [a, b] = calls.map((c) => c.headers.get("x-request-id"));
		expect(isValidRequestId(a)).toBe(true);
		expect(a).not.toBe(b);
	});

	test("maps the standard error body to ApiError with its code", async () => {
		const { api } = client(() => ({
			body: {
				error: {
					code: "RATE_LIMITED",
					message: "Slow down",
					requestId: "req-12345678",
				},
			},
			status: 429,
		}));
		const error = await api.get("/api/x").catch((e: unknown) => e);
		expect(error).toBeInstanceOf(ApiError);
		expect(error).toMatchObject({
			code: "RATE_LIMITED",
			message: "Slow down",
			requestId: "req-12345678",
			status: 429,
		});
	});

	test("non-JSON errors fall back to HTTP_<status>", async () => {
		const f = fakeFetch(() => ({ status: 502 }));
		const api = createApiClient({ fetch: f.impl, siteOrigin: "http://x.test" });
		await expect(api.get("/api/x")).rejects.toMatchObject({
			code: "HTTP_502",
			status: 502,
		});
	});

	test("getOrNull resolves 401 to null and rethrows other errors", async () => {
		const signedOut = client(() => ({
			body: { error: { code: "UNAUTHORIZED", message: "Sign in" } },
			status: 401,
		}));
		expect(await signedOut.api.getOrNull("/api/core/me")).toBeNull();
		const broken = client(() => ({ status: 500 }));
		await expect(broken.api.getOrNull("/api/core/me")).rejects.toBeInstanceOf(
			ApiError
		);
	});
});

const server = (id: string, players: number, live = true): ServerView => ({
	address: `1.1.1.1:${id}`,
	alias: id,
	connectUrl: `steam://connect/1.1.1.1:${id}`,
	live,
	region: "eu",
	serverId: id,
	state: {
		hostname: id,
		locked: false,
		map: "pl_x",
		mapName: "x",
		players,
		slots: 24,
	},
});

describe("popup data", () => {
	test("topServers keeps live servers, busiest first", () => {
		const list = [server("a", 3), server("b", 20), server("c", 9, false)];
		expect(topServers(list).map((s) => s.serverId)).toEqual(["b", "a"]);
		expect(topServers(list, 1)).toHaveLength(1);
	});

	test("loads everything and flags an outdated build", async () => {
		const { api, calls } = client((url) => {
			switch (url.pathname) {
				case "/api/servers/playercount":
					return {
						body: { ingame: 5, servers: 1, total: 9, web: 4 },
						status: 200,
					};
				case "/api/servers":
					return { body: { servers: [server("a", 5)] }, status: 200 };
				case "/api/core/viewer":
					return { body: null, status: 200 };
				case "/api/client-versions":
					return {
						body: { minimum: { extension: "0.2.0", native: "1.0.0" } },
						status: 200,
					};
				default:
					return { status: 404 };
			}
		});
		const data = await loadPopupData(api, "0.1.0");
		expect(data).toMatchObject({
			error: null,
			me: null,
			meError: null,
			updateRequired: true,
		});
		expect(data.servers).toHaveLength(1);
		// Signed out is a 200 null from /viewer: no 401 is ever requested.
		expect(calls.map((c) => c.url.pathname)).not.toContain("/api/core/me");
	});

	test("a signed-in viewer is the account", async () => {
		const me = { unreadNotifications: 2, user: { name: "Pyro" } };
		const { api } = client((url) =>
			url.pathname === "/api/core/viewer"
				? { body: me, status: 200 }
				: { status: 503 }
		);
		const data = await loadPopupData(api, "0.1.0");
		expect(data.me).toEqual(me as never);
		// The servers did not answer, but the site did: the account stays.
		expect(data.error).toBeNull();
		expect(data.meError).toBeNull();
	});

	test("a failed server list is an error, not an empty list", async () => {
		const { api } = client((url) => {
			switch (url.pathname) {
				case "/api/servers":
					return {
						body: { error: { code: "BUSY", message: "Too many requests" } },
						status: 429,
					};
				case "/api/servers/playercount":
					return {
						body: { ingame: 5, servers: 1, total: 9, web: 4 },
						status: 200,
					};
				default:
					return { status: 503 };
			}
		});
		const data = await loadPopupData(api, "0.1.0");
		expect(data.error).toBeNull();
		expect(data.servers).toEqual([]);
		expect(data.serversError).toBe("Too many requests");
	});

	test("reports the site as unreachable when neither servers nor an account load", async () => {
		const { api } = client(() => ({ status: 503 }));
		const data = await loadPopupData(api, "0.1.0");
		expect(data.error).toBe("titan.tf is unreachable.");
		expect(data.meError).toBe("titan.tf did not answer.");
		expect(data.updateRequired).toBe(false);
	});
});

describe("badgeText", () => {
	test("hides zero/unknown and caps at 99+", () => {
		expect(badgeText(null)).toBe("");
		expect(badgeText(0)).toBe("");
		expect(badgeText(7)).toBe("7");
		expect(badgeText(150)).toBe("99+");
	});
});
