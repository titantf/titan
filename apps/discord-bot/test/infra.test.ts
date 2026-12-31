// Config loading and the backend client.
import { describe, expect, test } from "bun:test";

import { BackendError, DISCORD_USER_HEADER, httpBackend } from "../src/backend";
import { ConfigError, loadConfig } from "../src/config";
import { isSafeOrigin } from "../src/origin";
import { card, ID } from "./fixtures";

const TOKEN = "t".repeat(40);
const PUBLIC_KEY = "ab".repeat(32);
const API = "https://api.hype.example.com";
const ENV = {
	BACKEND_URL: API,
	BOT_API_TOKEN: TOKEN,
	DISCORD_PUBLIC_KEY: PUBLIC_KEY,
	SITE_URL: "https://hype.example.com/",
};

const issues = (env: Record<string, string | undefined>) => {
	try {
		loadConfig(env);
	} catch (error) {
		return (error as ConfigError).issues.join("\n");
	}
	return "";
};

describe("config", () => {
	test("loads with defaults and normalises origins", () => {
		const { config, warnings } = loadConfig(ENV);
		expect(config.SITE_URL).toBe("https://hype.example.com");
		expect(config.BACKEND_URL).toBe(API);
		expect(config.SITE_NAME).toBe("Titan");
		expect(config.HOST).toBe("127.0.0.1");
		expect(config.PORT).toBe(8080);
		expect(config.BACKEND_TIMEOUT_MS).toBe(2500);
		expect(warnings).toEqual([]);
	});

	test("refuses a short token, a bad key and unsafe URLs, without echoing values", () => {
		const short = issues({ ...ENV, BOT_API_TOKEN: "short-secret-value" });
		expect(short).toContain("BOT_API_TOKEN");
		expect(short).not.toContain("short-secret-value");
		expect(issues({ ...ENV, DISCORD_PUBLIC_KEY: "nope" })).toContain(
			"DISCORD_PUBLIC_KEY"
		);
		expect(issues({ ...ENV, BACKEND_URL: "http://evil.example" })).toContain(
			"BACKEND_URL"
		);
		expect(
			issues({ ...ENV, BACKEND_URL: "https://user:pw@hype.example.com" })
		).toContain("BACKEND_URL");
		expect(issues({ ...ENV, SITE_URL: "javascript:alert(1)" })).toContain(
			"SITE_URL"
		);
		expect(issues({ ...ENV, BACKEND_TIMEOUT_MS: "5000" })).toContain(
			"BACKEND_TIMEOUT_MS"
		);
		expect(issues({})).toContain("BOT_API_TOKEN");
	});

	test("isSafeOrigin: https anywhere, http only for localhost and 127.0.0.1, no path", () => {
		for (const allowed of [
			"https://titan.tf",
			"https://api:3000",
			"https://10.0.0.5:8443",
			"http://localhost",
			"http://localhost:3000",
			"http://LOCALHOST:3000",
			"http://127.0.0.1",
			"http://127.0.0.1:3000",
		]) {
			expect(isSafeOrigin(allowed), allowed).toBe(true);
		}
		for (const refused of [
			// Names of a compose network: a resolver search domain can send them elsewhere.
			"http://api:3000",
			"http://server:3000",
			"http://titan.tf",
			"http://evil.example",
			"http://localhost.evil.example",
			"http://127.0.0.1.evil.example",
			"http://localhost.",
			"http://[::1]:3000",
			"http://0.0.0.0:3000",
			"http://10.0.0.5:3000",
			"http://192.168.1.5:3000",
			"http://host.docker.internal:3000",
			"http://user:pw@localhost:3000",
			"https://titan.tf/api",
			"https://titan.tf/?x=1",
			"ftp://titan.tf",
			"ws://localhost:3000",
			"localhost:3000",
			"",
		]) {
			expect(isSafeOrigin(refused), refused).toBe(false);
		}
	});

	test("BACKEND_URL: http loads for localhost and 127.0.0.1 only, https loads anywhere", () => {
		for (const url of [
			"http://localhost:3000",
			"http://127.0.0.1:3000",
			"https://titan.tf",
		]) {
			expect(loadConfig({ ...ENV, BACKEND_URL: url }).config.BACKEND_URL).toBe(
				url
			);
		}
		for (const url of [
			"http://api:3000",
			"http://server:3000",
			"http://titan.tf",
			"http://[::1]:3000",
		]) {
			const problem = issues({ ...ENV, BACKEND_URL: url });
			expect(problem, url).toContain("BACKEND_URL");
			expect(problem, url).toContain("http only for localhost or 127.0.0.1");
		}
	});

	test("reads *_FILE secrets, warns about loose permissions, refuses both forms", () => {
		const { BOT_API_TOKEN: _token, ...rest } = ENV;
		const io = {
			mode: () => 0o10_0400,
			readFile: () => `${TOKEN}\n`,
		};
		const loaded = loadConfig(
			{ ...rest, BOT_API_TOKEN_FILE: "/run/secrets/bot_api_token" },
			io
		);
		expect(loaded.config.BOT_API_TOKEN).toBe(TOKEN);
		expect(loaded.warnings).toEqual([]);

		const loose = loadConfig(
			{ ...rest, BOT_API_TOKEN_FILE: "/run/secrets/bot_api_token" },
			{ ...io, mode: () => 0o10_0644 }
		);
		expect(loose.warnings[0]).toContain("chmod 400");

		expect(() =>
			loadConfig({ ...ENV, BOT_API_TOKEN_FILE: "/run/secrets/x" }, io)
		).toThrow(ConfigError);
		expect(() =>
			loadConfig(
				{ ...rest, BOT_API_TOKEN_FILE: "/missing" },
				{
					...io,
					readFile: () => {
						throw Object.assign(new Error("no"), { code: "ENOENT" });
					},
				}
			)
		).toThrow("cannot read secret file: ENOENT");
	});
});

describe("httpBackend", () => {
	function setup(
		respond: (url: string, init: RequestInit) => Response | Promise<Response>
	) {
		const seen: { init: RequestInit; url: string }[] = [];
		let clock = 0;
		const backend = httpBackend({
			baseUrl: API,
			fetch: ((url: string, init: RequestInit) => {
				seen.push({ init, url });
				return Promise.resolve(respond(url, init));
			}) as unknown as typeof fetch,
			now: () => clock,
			timeoutMs: 2500,
			token: TOKEN,
		});
		const advance = (ms: number) => {
			clock += ms;
			return clock;
		};
		return { advance, backend, seen };
	}
	const ok = (body: unknown) => Response.json(body);

	test("sends the bearer token, refuses redirects and encodes what users typed", async () => {
		const { backend, seen } = setup(() =>
			ok({ player: null, status: "not_found" })
		);
		expect(await backend.player("a b/../&x=1?#")).toEqual({
			status: "not_found",
		});
		expect(seen[0]?.url).toBe(
			`${API}/api/discord/bot/players?q=a%20b%2F..%2F%26x%3D1%3F%23`
		);
		const headers = seen[0]?.init.headers as Record<string, string>;
		expect(headers.Authorization).toBe(`Bearer ${TOKEN}`);
		expect(headers[DISCORD_USER_HEADER]).toBeUndefined();
		expect(seen[0]?.init.redirect).toBe("error");
		expect(seen[0]?.init.signal).toBeInstanceOf(AbortSignal);
	});

	const headersOf = (init: RequestInit | undefined) =>
		(init?.headers ?? {}) as Record<string, string>;

	test("links: self flag, ok and not_found shapes, DELETE for unlink", async () => {
		const { backend, seen } = setup((url, init) => {
			if (init.method === "DELETE") {
				return ok({ removed: true });
			}
			return url.includes("self=true")
				? ok({ player: card({ private: true }), status: "ok" })
				: ok({ player: null, status: "not_found" });
		});
		expect((await backend.linked(ID.hidden, true)).status).toBe("ok");
		expect(seen.at(-1)?.url).toBe(`${API}/api/discord/bot/link?self=true`);
		expect(await backend.linked(ID.hidden, false)).toEqual({
			status: "not_found",
		});
		expect(seen.at(-1)?.url).toBe(`${API}/api/discord/bot/link?self=false`);
		expect(await backend.unlink(ID.hidden)).toBe(true);
		expect(seen.at(-1)?.url).toBe(`${API}/api/discord/bot/link`);
		expect(seen.at(-1)?.init.method).toBe("DELETE");
	});

	test("the Discord id travels in a header, never in the URL", async () => {
		const { backend, seen } = setup((url, init) => {
			if (init.method === "DELETE") {
				return ok({ removed: false });
			}
			return url.endsWith("/sharing")
				? ok({ linked: true, shared: init.method === "PUT" })
				: ok({ player: null, status: "not_found" });
		});
		await backend.linked(ID.alpha, false);
		await backend.linked(ID.alpha, true);
		await backend.sharing(ID.alpha);
		await backend.setSharing(ID.alpha, true);
		await backend.unlink(ID.alpha);
		expect(seen).toHaveLength(5);
		for (const { init, url } of seen) {
			expect(url).not.toContain(ID.alpha);
			expect(String(init.body ?? "")).not.toContain(ID.alpha);
			expect(headersOf(init)[DISCORD_USER_HEADER]).toBe(ID.alpha);
			expect(headersOf(init).Authorization).toBe(`Bearer ${TOKEN}`);
			expect(init.redirect).toBe("error");
		}
	});

	test("sharing: GET reads the setting, PUT sends the explicit target state", async () => {
		const { backend, seen } = setup((_url, init) =>
			init.method === "PUT"
				? ok({ linked: true, shared: JSON.parse(String(init.body)).shared })
				: ok({ linked: true, shared: false })
		);
		expect(await backend.sharing(ID.alpha)).toEqual({
			linked: true,
			shared: false,
		});
		expect(seen.at(-1)?.url).toBe(`${API}/api/discord/bot/link/sharing`);
		expect(seen.at(-1)?.init.method).toBe("GET");
		expect(seen.at(-1)?.init.body).toBeUndefined();

		expect(await backend.setSharing(ID.alpha, true)).toEqual({
			linked: true,
			shared: true,
		});
		expect(seen.at(-1)?.url).toBe(`${API}/api/discord/bot/link/sharing`);
		expect(seen.at(-1)?.init.method).toBe("PUT");
		expect(seen.at(-1)?.init.body).toBe('{"shared":true}');
		expect(headersOf(seen.at(-1)?.init)["Content-Type"]).toBe(
			"application/json"
		);

		expect(await backend.setSharing(ID.alpha, false)).toEqual({
			linked: true,
			shared: false,
		});
		expect(seen.at(-1)?.init.body).toBe('{"shared":false}');
	});

	test("an answer that still says private is refused: the bot knows only ok and not_found", async () => {
		const { backend } = setup(() => ok({ player: null, status: "private" }));
		const error = await backend.linked(ID.hidden, false).catch((e) => e);
		expect(error).toBeInstanceOf(BackendError);
		expect(error.message).toBe("backend answer has an unknown shape");
	});

	test("leaderboards are kept for a minute, then fetched again", async () => {
		const { backend, seen, advance } = setup(() =>
			ok({
				board: "overall",
				rows: [{ countryCode: null, name: "Alpha", rank: 1 }],
			})
		);
		await backend.leaderboard("overall");
		await backend.leaderboard("overall");
		expect(seen).toHaveLength(1);
		advance(61_000);
		await backend.leaderboard("overall");
		expect(seen).toHaveLength(2);
	});

	test("errors, wrong shapes and non-JSON become BackendError without the token", async () => {
		const failing = [
			setup(() => new Response("no", { status: 401 })),
			setup(() => ok({ status: "ok" })),
			setup(() => new Response("<html>")),
			setup(() => {
				throw new TypeError(`fetch failed for Bearer ${TOKEN}`);
			}),
		];
		for (const { backend } of failing) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			const error = await backend.linked(ID.alpha, true).catch((e) => e);
			expect(error).toBeInstanceOf(BackendError);
			expect(String(error.message)).not.toContain(TOKEN);
		}
		const timeout = setup(() => {
			throw Object.assign(new Error("x"), { name: "TimeoutError" });
		});
		const error = await timeout.backend.unlink(ID.alpha).catch((e) => e);
		expect(error.message).toBe("backend timed out");
	});
});
