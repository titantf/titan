// Token storage, backoff, health, alerting, lifecycle, single-instance lock,
// monitor, login bootstrap and the deployment files. Config, log redaction
// and request signing are in infra-config.test.ts.
import { describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAlerter } from "../src/alert";
import { BackendError } from "../src/backend";
import { backoffDelay, retry } from "../src/backoff";
import { evaluateHealth, type HealthStatus } from "../src/health";
import { acquireInstanceLock, InstanceLockError } from "../src/instance-lock";
import { createLifecycle, ExitCode } from "../src/lifecycle";
import { type LoginClient, runLogin } from "../src/login";
import { BotMonitor, LeaseHeldError } from "../src/monitor";
import { FileTokenStore } from "../src/token-store";
import { SECRETS } from "./env-fixtures";
import { captureLogger } from "./fixtures";

describe("backoff", () => {
	test("exponential with jitter, capped", () => {
		const opts = { baseMs: 1000, maxMs: 60_000 };
		expect(backoffDelay(0, opts, () => 0)).toBe(500);
		expect(backoffDelay(0, opts, () => 1)).toBe(1000);
		expect(backoffDelay(3, opts, () => 1)).toBe(8000);
		expect(backoffDelay(30, opts, () => 1)).toBe(60_000);
	});

	test("retry stops on non-retryable errors", async () => {
		let n = 0;
		await expect(
			retry(
				() => {
					n += 1;
					return Promise.reject(new BackendError(400, "BAD", "bad"));
				},
				{
					attempts: 5,
					baseMs: 1,
					maxMs: 1,
					shouldRetry: (e) => (e as BackendError).retryable,
					sleep: () => Promise.resolve(),
				}
			)
		).rejects.toBeInstanceOf(BackendError);
		expect(n).toBe(1);
	});
});

describe("token store", () => {
	test("refresh token file is written atomically with 0600 in a 0700 dir", () => {
		const dir = join(mkdtempSync(join(tmpdir(), "tb-")), "data");
		const store = new FileTokenStore(dir);
		expect(store.read()).toBeNull();
		store.write("refresh-token-value");
		expect(store.read()).toBe("refresh-token-value");
		// Windows has no POSIX permission bits (stat reports 0o666 / 0o777).
		if (process.platform !== "win32") {
			expect(statSync(store.path).mode % 0o1000).toBe(0o600);
			expect(statSync(dir).mode % 0o1000).toBe(0o700);
		}
		store.clear();
		expect(store.read()).toBeNull();
	});
});

describe("health", () => {
	const base: HealthStatus = {
		inventoryPaused: false,
		lastPollSuccessAt: null,
		loggedOn: true,
		pollFailures: 0,
		shuttingDown: false,
		startedAt: 0,
		webSessionAt: 1,
	};
	test("healthy only when logged on with a web session and recent polls", () => {
		const now = 1_000_000;
		expect(
			evaluateHealth({ ...base, lastPollSuccessAt: now - 1000 }, 30_000, now).ok
		).toBe(true);
		expect(evaluateHealth({ ...base }, 30_000, now).ok).toBe(false);
		expect(
			evaluateHealth(
				{ ...base, lastPollSuccessAt: now, loggedOn: false },
				30_000,
				now
			).ok
		).toBe(false);
		expect(
			evaluateHealth(
				{ ...base, lastPollSuccessAt: now, shuttingDown: true },
				30_000,
				now
			).ok
		).toBe(false);
		// inventory hard cap: not ready until swept
		expect(
			evaluateHealth(
				{ ...base, inventoryPaused: true, lastPollSuccessAt: now },
				30_000,
				now
			).ok
		).toBe(false);
	});

	test("bodies reveal bot state only when HEALTH_VERBOSE is on", () => {
		const now = 1_000_000;
		const status = { ...base, lastPollSuccessAt: now };
		expect(evaluateHealth(status, 30_000, now).body).toEqual({ ok: true });
		expect(evaluateHealth(status, 30_000, now, true).body).toMatchObject({
			loggedOn: true,
			ok: true,
			uptimeSec: 1000,
		});
	});
});

describe("alerting", () => {
	test("webhook POST with dedupe; failures never throw", async () => {
		const posts: string[] = [];
		let now = 0;
		const alert = createAlerter({
			fetch: ((_url: string, init?: RequestInit) => {
				posts.push(String(init?.body));
				return Promise.resolve(new Response("ok"));
			}) as unknown as typeof fetch,
			logger: captureLogger().logger,
			minIntervalMs: 60_000,
			now: () => now,
			url: "https://hooks.example.com/x",
		});
		await alert("offer.fulfil_rejected", { tradeOfferId: "1" });
		await alert("offer.fulfil_rejected", { tradeOfferId: "1" });
		await alert("offer.fulfil_rejected", { tradeOfferId: "2" });
		now = 120_000;
		await alert("offer.fulfil_rejected", { tradeOfferId: "1" });
		expect(posts).toHaveLength(3);
		expect(JSON.parse(posts[0] as string).text).toContain(
			"offer.fulfil_rejected tradeOfferId=1"
		);
		const broken = createAlerter({
			fetch: (() =>
				Promise.reject(new Error("down"))) as unknown as typeof fetch,
			logger: captureLogger().logger,
			url: "https://hooks.example.com/x",
		});
		await broken("bot.fatal", {});
	});

	test("two orders with one reason are two alerts", async () => {
		const posts: string[] = [];
		const alert = createAlerter({
			fetch: ((_url: string, init?: RequestInit) => {
				posts.push(String(init?.body));
				return Promise.resolve(new Response("ok"));
			}) as unknown as typeof fetch,
			logger: captureLogger().logger,
			now: () => 0,
			url: "https://hooks.example.com/x",
		});
		const reason = "NOT_PREPARED";
		await alert("payout.released", { orderId: "a", reason });
		await alert("payout.released", { orderId: "b", reason });
		await alert("payout.released", { orderId: "b", reason });
		expect(posts).toHaveLength(2);
	});

	test("an alert the webhook refused may go again after a minute", async () => {
		const answers = [429, 200];
		let now = 0;
		let posts = 0;
		const alert = createAlerter({
			fetch: (() => {
				posts += 1;
				return Promise.resolve(
					new Response(null, { status: answers.shift() ?? 200 })
				);
			}) as unknown as typeof fetch,
			logger: captureLogger().logger,
			now: () => now,
			url: "https://hooks.example.com/x",
		});
		const send = () => alert("payment.reversed", { orderId: "a" });
		await send();
		await send();
		expect(posts).toBe(1);
		now = 60_000;
		await send();
		expect(posts).toBe(2);
		now = 120_000;
		await send();
		expect(posts).toBe(2);
	});
});

describe("lifecycle", () => {
	test("fatal conditions stop everything in order and exit non-zero", async () => {
		const ran: string[] = [];
		const codes: number[] = [];
		const alerts: string[] = [];
		const life = createLifecycle({
			alert: (event) => alerts.push(event),
			exit: (code) => codes.push(code),
			logger: captureLogger().logger,
		});
		life.onStop("processor", () => ran.push("processor"));
		life.onStop("steam", () => {
			ran.push("steam");
			throw new Error("already gone");
		});
		life.onStop("health", () => ran.push("health"));
		await Promise.all([
			life.fatal("wrong-steam-account"),
			life.fatal("again"),
			life.shutdown("SIGTERM"),
		]);
		expect(ran).toEqual(["processor", "steam", "health"]);
		expect(codes).toEqual([ExitCode.Fatal]);
		expect(alerts).toEqual(["bot.fatal", "bot.fatal"]);

		const crash: number[] = [];
		const life2 = createLifecycle({
			exit: (code) => crash.push(code),
			logger: captureLogger().logger,
		});
		await life2.fatal("uncaught-exception", ExitCode.Software);
		expect(crash).toEqual([70]);
	});
});

describe("single instance", () => {
	test("lock file: a live other process blocks, a dead one or our own pid is taken over", () => {
		const dir = mkdtempSync(join(tmpdir(), "tb-lock-"));
		const a = acquireInstanceLock(dir, { isAlive: () => true, pid: 100 });
		expect(() =>
			acquireInstanceLock(dir, { isAlive: () => true, pid: 200 })
		).toThrow(InstanceLockError);
		// crash: pid 100 is gone
		const b = acquireInstanceLock(dir, { isAlive: () => false, pid: 200 });
		a.release(); // not ours anymore: keeps b's lock
		expect(() =>
			acquireInstanceLock(dir, { isAlive: () => true, pid: 300 })
		).toThrow(InstanceLockError);
		b.release();
		acquireInstanceLock(dir, { isAlive: () => true, pid: 300 }).release();
	});
});

describe("monitor", () => {
	const status = (): HealthStatus => ({
		inventoryPaused: false,
		lastPollSuccessAt: null,
		loggedOn: true,
		pollFailures: 0,
		shuttingDown: false,
		startedAt: 0,
		webSessionAt: 1,
	});

	test("inventory caps alert and pause intake; heartbeats carry it; a lost lease stops the bot", async () => {
		const beats: Record<string, unknown>[] = [];
		const alerts: string[] = [];
		let keys = 10;
		const lease: { held: boolean } = { held: Boolean(process.env.NEVER_SET) };
		let lost = 0;
		const s = status();
		const monitor = new BotMonitor({
			alert: (event) => alerts.push(event),
			backend: {
				heartbeat: (input) => {
					if (lease.held) {
						return Promise.reject(new BackendError(409, "LEASE_HELD", "held"));
					}
					beats.push({ ...input });
					return Promise.resolve({ leaseTtlMs: 90_000 });
				},
				releaseLease: () => Promise.resolve(),
			},
			countKeys: () => Promise.resolve(keys),
			hardCap: 100,
			healthy: () => true,
			logger: captureLogger().logger,
			onLeaseLost: () => {
				lost += 1;
			},
			softCap: 50,
			status: s,
		});
		await monitor.tick();
		expect(alerts).toEqual([]);
		keys = 60;
		await monitor.tick();
		expect(alerts).toEqual(["inventory.soft_cap"]);
		expect(s.inventoryPaused).toBe(false);
		keys = 150;
		await monitor.tick();
		expect(s.inventoryPaused).toBe(true);
		expect(beats.at(-1)).toMatchObject({
			inventoryKeys: 150,
			orderOffers: false,
			paused: true,
		});
		keys = 0; // swept
		await monitor.tick();
		expect(s.inventoryPaused).toBe(false);

		lease.held = true;
		await expect(monitor.acquire()).rejects.toBeInstanceOf(LeaseHeldError);
		await monitor.tick();
		expect(lost).toBe(1);
		expect(alerts).toContain("bot.lease_lost");
	});
});

describe("login bootstrap", () => {
	class FakeLoginClient extends EventEmitter {
		loggedOff = false;
		details: unknown = null;
		logOn(details: unknown) {
			this.details = details;
			queueMicrotask(() =>
				this.emit("steamGuard", null, (code: string) => {
					expect(code).toBe("12345");
					this.emit("refreshToken", "eyJhbGciOiJFZERTQSJ9.new.token");
				})
			);
		}
		logOff() {
			this.loggedOff = true;
		}
	}

	test("stores only the refresh token, then logs off", async () => {
		const client = new FakeLoginClient();
		let stored: string | null = null;
		await runLogin({
			accountName: "hypebot",
			client: client as unknown as LoginClient,
			code: () => Promise.resolve("12345"),
			password: SECRETS.STEAM_PASSWORD,
			tokens: {
				clear: () => undefined,
				read: () => stored,
				write: (t) => {
					stored = t;
				},
			},
		});
		expect(stored as string | null).toBe("eyJhbGciOiJFZERTQSJ9.new.token");
		expect(client.loggedOff).toBe(true);
	});
});

/** `COPY --from=deps /repo/apps/trade-bot /app/apps/trade-bot` would ship .env, data/, secrets/, test/. */
const WHOLE_APP_COPY = /\/repo\/apps\/trade-bot\s+\/app\/apps\/trade-bot\s*$/m;

describe("deployment files (secrets-ops-docker, compose perms, health bind)", () => {
	const read = (rel: string) =>
		readFileSync(join(import.meta.dir, "..", rel), "utf8");

	test("the runtime image copies only what runs; every builder ignores secrets", () => {
		const dockerfile = read("Dockerfile");
		const runtime = dockerfile.slice(dockerfile.indexOf("AS runtime"));
		expect(runtime).not.toMatch(WHOLE_APP_COPY);
		expect(runtime).toContain("/repo/apps/trade-bot/src");
		expect(runtime).not.toContain("test");
		expect(runtime).toContain("HEALTH_HOST=0.0.0.0");
		expect(runtime).toContain("adduser -u 10001");
		for (const ignore of [
			read("../../.dockerignore"),
			read("Dockerfile.dockerignore"),
		]) {
			for (const pattern of [
				"**/.env",
				"**/.env.*",
				"**/secrets",
				"**/data",
				"**/*.maFile",
			]) {
				expect(ignore.split("\n")).toContain(pattern);
			}
		}
	});

	test("compose: secrets outside the repo, fixed uid, no Steam login secrets", () => {
		const compose = read("docker-compose.example.yml");
		expect(compose).not.toContain("./secrets/");
		expect(compose).toContain('user: "10001:10001"');
		expect(compose).not.toContain("STEAM_IDENTITY_SECRET");
		expect(compose).not.toContain("STEAM_PASSWORD_FILE");
		expect(compose).toContain("127.0.0.1:8080:8080");
	});
});
