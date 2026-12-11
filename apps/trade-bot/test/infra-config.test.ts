// Config validation, log redaction and backend request signing. Token
// storage, health, alerting, lifecycle, the single-instance lock, monitor,
// login bootstrap and the deployment files are in infra.test.ts.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BackendError } from "../src/backend";
import { BackendClient } from "../src/backend";
import { ConfigError, isSafeBackendUrl, loadConfig } from "../src/config";
import { REDACTED } from "../src/logger";
import { canonicalRequest, sha256Hex, signCanonical } from "../src/signing";
import { ENV, SECRETS, TOKEN_ONLY } from "./env-fixtures";
import { captureLogger } from "./fixtures";

describe("config", () => {
	test("valid env parses with safe defaults", () => {
		const { config, secrets } = loadConfig(ENV);
		expect(config.POLL_INTERVAL_MS).toBe(30_000);
		expect(config.ESCROW_POLICY).toBe("decline");
		// health is loopback-only and terse unless asked otherwise
		expect(config.HEALTH_HOST).toBe("127.0.0.1");
		expect(config.HEALTH_VERBOSE).toBe(false);
		expect(secrets).toContain(SECRETS.STEAM_PASSWORD);
		expect(secrets).toHaveLength(4);
	});

	test("token-only mode needs no password, shared or identity secret", () => {
		const { config, secrets, warnings } = loadConfig(TOKEN_ONLY);
		expect(config.STEAM_PASSWORD).toBeUndefined();
		expect(config.STEAM_SHARED_SECRET).toBeUndefined();
		expect("STEAM_IDENTITY_SECRET" in config).toBe(false);
		expect(secrets).toHaveLength(2);
		expect(warnings).toEqual([]);
		// a leftover identity_secret is ignored with a warning, never loaded
		const leftover = loadConfig({
			...TOKEN_ONLY,
			STEAM_IDENTITY_SECRET: "aWRlbnRpdHlzZWNyZXQxMjM0NTY=",
		});
		expect(leftover.secrets).not.toContain("aWRlbnRpdHlzZWNyZXQxMjM0NTY=");
		expect(leftover.warnings.join(" ")).toContain("STEAM_IDENTITY_SECRET");
		// half a password login is a config error
		expect(() =>
			loadConfig({ ...TOKEN_ONLY, STEAM_PASSWORD: SECRETS.STEAM_PASSWORD })
		).toThrow(ConfigError);
		// BOT_STEAM_ID is required (wrong-account check)
		const { BOT_STEAM_ID: _omit, ...noId } = TOKEN_ONLY;
		expect(() => loadConfig(noId)).toThrow(ConfigError);
	});

	test("BACKEND_URL: http only to local hosts, userinfo cannot smuggle a remote host", () => {
		expect(isSafeBackendUrl("https://hype.example.com")).toBe(true);
		expect(isSafeBackendUrl("http://localhost:3000")).toBe(true);
		expect(isSafeBackendUrl("http://server:3000/api")).toBe(true);
		for (const bad of [
			"http://server:x@backend.example.com",
			"http://localhost:1@203.0.113.5/api",
			"http://localhost.evil.com",
			"https://user:pw@hype.example.com",
			"http://evil.example.com",
		]) {
			expect(isSafeBackendUrl(bad)).toBe(false);
			expect(() => loadConfig({ ...ENV, BACKEND_URL: bad })).toThrow(
				ConfigError
			);
		}
	});

	test("group/world-readable secret files produce a warning", () => {
		const { warnings } = loadConfig(
			{
				...TOKEN_ONLY,
				BOT_API_TOKEN: "",
				BOT_API_TOKEN_FILE: "/run/secrets/t",
			},
			{ mode: () => 0o10_0644, readFile: () => SECRETS.BOT_API_TOKEN }
		);
		expect(warnings.join(" ")).toContain("BOT_API_TOKEN_FILE");
		const strict = loadConfig(
			{
				...TOKEN_ONLY,
				BOT_API_TOKEN: "",
				BOT_API_TOKEN_FILE: "/run/secrets/t",
			},
			{ mode: () => 0o10_0400, readFile: () => SECRETS.BOT_API_TOKEN }
		);
		expect(strict.warnings).toEqual([]);
	});

	test("errors name keys but never echo values", () => {
		try {
			loadConfig({
				...ENV,
				POLL_INTERVAL_MS: "1000",
				STEAM_SHARED_SECRET: "not-a-secret-hunter2-very-secret",
			});
			throw new Error("should fail");
		} catch (error) {
			expect(error).toBeInstanceOf(ConfigError);
			const msg = (error as Error).message;
			expect(msg).toContain("POLL_INTERVAL_MS");
			expect(msg).toContain("STEAM_SHARED_SECRET");
			expect(msg).not.toContain("hunter2");
		}
		expect(() => loadConfig({ ...ENV, BOT_API_TOKEN: "" })).toThrow(
			ConfigError
		);
		expect(() =>
			loadConfig({ ...ENV, BACKEND_URL: "http://evil.example.com" })
		).toThrow(ConfigError);
	});

	test("secrets can come from *_FILE", () => {
		const dir = mkdtempSync(join(tmpdir(), "tb-"));
		const file = join(dir, "pw");
		writeFileSync(file, "from-file-password\n");
		const { STEAM_PASSWORD: _omit, ...rest } = ENV;
		const { config } = loadConfig({ ...rest, STEAM_PASSWORD_FILE: file });
		expect(config.STEAM_PASSWORD).toBe("from-file-password");
	});
});

describe("logger redaction", () => {
	test("secret values and secret fields never reach the output", () => {
		const { logger, raw } = captureLogger(Object.values(SECRETS));
		logger.info({ password: "x", refreshToken: "y" }, "fields");
		logger.info(`message with ${SECRETS.STEAM_PASSWORD} inline`);
		logger.warn(
			{ nested: { deep: [`token=${SECRETS.BOT_API_TOKEN}`] } },
			"nested"
		);
		logger.error(
			{ err: new Error(`login failed for ${SECRETS.STEAM_PASSWORD}`) },
			"error"
		);
		const out = raw.join("");
		for (const s of Object.values(SECRETS)) {
			expect(out).not.toContain(s);
		}
		expect(out).toContain(REDACTED);
	});

	test("`{ err }` keeps the error's message, type, cause and stack", () => {
		const { logger, raw } = captureLogger();
		const cause = Object.assign(new Error("getaddrinfo ENOTFOUND api"), {
			code: "ENOTFOUND",
		});
		logger.warn(
			{
				code: "NETWORK",
				err: new Error("backend unreachable: TypeError", { cause }),
			},
			"waiting for the backend lease"
		);
		logger.warn({ err: "plain string" }, "string err");
		const [line, stringLine] = raw.map(
			(l) => JSON.parse(l) as { err: Record<string, unknown> }
		);
		expect(line?.err.message).toBe("backend unreachable: TypeError");
		expect(line?.err.type).toBe("Error");
		expect(line?.err.cause).toMatchObject({
			code: "ENOTFOUND",
			message: "getaddrinfo ENOTFOUND api",
		});
		expect(String(line?.err.stack)).toContain("backend unreachable");
		expect(JSON.stringify(line)).not.toContain("[object Object]");
		expect(stringLine?.err).toEqual({ message: "plain string" });
	});

	test("secrets registered later (refresh token) are scrubbed too", () => {
		const { logger, raw, scrubber } = captureLogger();
		scrubber.add("eyJhbGciOiJFZERTQSJ9.refresh.token");
		logger.info({ value: "eyJhbGciOiJFZERTQSJ9.refresh.token" }, "x");
		expect(raw.join("")).not.toContain("refresh.token");
	});

	test("library errors never dump HTTP bodies; cookies and URL-encoded secrets are scrubbed", () => {
		const { logger, raw, scrubber } = captureLogger([
			SECRETS.STEAM_SHARED_SECRET,
		]);
		const cookie = "76561198000000000||eyJhbGciOiJFZERTQSJ9.session.jwt";
		scrubber.add(cookie);
		// what steam-tradeoffer-manager's webapi.js throws
		const err = Object.assign(new Error("HTTP error 500"), {
			body: { response: { offer: { message: "partner PII here" } } },
			eresult: 2,
			request: { headers: { cookie: `steamLoginSecure=${cookie}` } },
		});
		logger.warn({ err }, "getOffer failed");
		logger.warn({ error: err }, "under another key");
		logger.info(`url ${encodeURIComponent(SECRETS.STEAM_SHARED_SECRET)}`);
		logger.info(`cookie ${encodeURIComponent(cookie)}`);
		const out = raw.join("");
		expect(out).not.toContain("partner PII here");
		expect(out).not.toContain("session.jwt");
		expect(out).not.toContain(encodeURIComponent(SECRETS.STEAM_SHARED_SECRET));
		expect(out).toContain("HTTP error 500");
		expect(out).toContain('"eresult":2');
	});
});

describe("backend client signing", () => {
	test("shared test vector (mirrors apps/server tradebot tests)", () => {
		const canonical = canonicalRequest({
			body: '{"a":1}',
			method: "post",
			nonce: "00112233445566778899aabbccddeeff",
			path: "/api/tradebot/bot/fulfil",
			timestamp: "1700000000000",
		});
		expect(canonical.split("\n")[4]).toBe(sha256Hex('{"a":1}'));
		expect(signCanonical("test-secret", canonical)).toBe(
			"543ddb6d356f55123c9db253fd4a1131a133aa94148a56c6123f84e691fe3360"
		);
	});

	test("requests carry a valid signature over method, path, query and body", async () => {
		const seen: Request[] = [];
		const client = new BackendClient({
			baseUrl: "https://hype.example.com/",
			fetch: ((input: string | URL | Request, init?: RequestInit) => {
				seen.push(new Request(String(input), init));
				return Promise.resolve(Response.json({ duplicate: false }));
			}) as typeof fetch,
			hmacSecret: SECRETS.BOT_HMAC_SECRET,
			token: SECRETS.BOT_API_TOKEN,
		});
		await client.fulfil({
			keys: ["1", "2"],
			orderId: "a".repeat(24),
			receivedAt: "2026-01-01T00:00:00.000Z",
			tradeId: "456",
			tradeOfferId: "123",
			tradeStatus: 3,
		});
		const req = seen[0] as Request;
		const url = new URL(req.url);
		expect(url.pathname).toBe("/api/tradebot/bot/fulfil");
		expect(req.headers.get("authorization")).toBe(
			`Bearer ${SECRETS.BOT_API_TOKEN}`
		);
		const body = await req.text();
		const expected = signCanonical(
			SECRETS.BOT_HMAC_SECRET,
			canonicalRequest({
				body,
				method: "POST",
				nonce: req.headers.get("x-bot-nonce") ?? "",
				path: url.pathname,
				timestamp: req.headers.get("x-bot-timestamp") ?? "",
			})
		);
		expect(req.headers.get("x-bot-signature")).toBe(expected);
		// every request gets a fresh nonce
		await client.unfulfilled().catch(() => undefined);
		expect(seen[1]?.headers.get("x-bot-nonce")).not.toBe(
			req.headers.get("x-bot-nonce")
		);
	});

	test("5xx/429/network errors are retryable, 4xx are not", async () => {
		const respond = (status: number) =>
			new BackendClient({
				baseUrl: "https://hype.example.com",
				fetch: (() =>
					Promise.resolve(
						Response.json({ error: { code: "X", message: "m" } }, { status })
					)) as unknown as typeof fetch,
				hmacSecret: SECRETS.BOT_HMAC_SECRET,
				token: SECRETS.BOT_API_TOKEN,
			});
		const errorFor = (status: number) =>
			respond(status)
				.unfulfilled()
				.catch((e: BackendError) => e);
		expect(((await errorFor(503)) as BackendError).retryable).toBe(true);
		expect(((await errorFor(429)) as BackendError).retryable).toBe(true);
		expect(((await errorFor(409)) as BackendError).retryable).toBe(false);
		const down = new BackendClient({
			baseUrl: "https://hype.example.com",
			fetch: (() =>
				Promise.reject(
					new TypeError("fetch failed")
				)) as unknown as typeof fetch,
			hmacSecret: SECRETS.BOT_HMAC_SECRET,
			token: SECRETS.BOT_API_TOKEN,
		});
		const networkErr = await down.unfulfilled().catch((x: BackendError) => x);
		expect((networkErr as BackendError).retryable).toBe(true);
	});
});
