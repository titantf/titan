// `bun run login:session`: app approval, a code from the code file, TOTP, and
// timeouts, against a fake steam-session LoginSession (no Steam login).
import { describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";

import { EAuthSessionGuardType } from "steam-session";

import { runSessionLogin, type SessionLike } from "../src/session-login";

class FakeSession extends EventEmitter {
	loginTimeout = 0;
	refreshToken = "";
	cancelled = false;
	started: {
		accountName: string;
		password: string;
		steamGuardCode?: string;
	}[] = [];
	submitted: string[] = [];
	private readonly actions: EAuthSessionGuardType[];
	private readonly goodCode = "ABCDE";
	constructor(actions: EAuthSessionGuardType[]) {
		super();
		this.actions = actions;
	}
	startWithCredentials(details: {
		accountName: string;
		password: string;
		steamGuardCode?: string;
	}) {
		this.started.push(details);
		if (details.steamGuardCode) {
			this.succeed();
			return Promise.resolve({ actionRequired: false });
		}
		return Promise.resolve({
			actionRequired: true,
			validActions: this.actions.map((type) => ({ type })),
		});
	}
	submitSteamGuardCode(code: string) {
		this.submitted.push(code);
		if (code !== this.goodCode) {
			return Promise.reject(new Error("InvalidLoginAuthCode"));
		}
		this.succeed();
		return Promise.resolve();
	}
	cancelLoginAttempt() {
		this.cancelled = true;
	}
	succeed() {
		this.refreshToken = "eyJ.refresh.token";
		setTimeout(() => this.emit("authenticated"), 1);
	}
}

function run(session: FakeSession, codes: (string | null)[], extra = {}) {
	const written: string[] = [];
	const log: string[] = [];
	const promise = runSessionLogin({
		accountName: "hypebot",
		log: (l) => log.push(l),
		password: "correct horse battery",
		pollMs: 1,
		readCode: () => (codes.length ? (codes.shift() ?? null) : null),
		session: session as unknown as SessionLike,
		tokens: {
			clear: () => undefined,
			read: () => null,
			write: (t) => written.push(t),
		},
		...extra,
	});
	return { log, promise, written };
}

describe("login:session", () => {
	test("approval in the Steam app stores the refresh token", async () => {
		const session = new FakeSession([EAuthSessionGuardType.DeviceConfirmation]);
		const { log, promise, written } = run(session, []);
		setTimeout(() => session.succeed(), 5);
		await promise;
		expect(written).toEqual(["eyJ.refresh.token"]);
		expect(log.join(" ")).toContain(
			"approve the sign-in in the Steam mobile app"
		);
		expect(session.loginTimeout).toBe(10 * 60_000);
	});

	test("an emailed code from the code file; a wrong code waits for the next", async () => {
		const session = new FakeSession([EAuthSessionGuardType.EmailCode]);
		const { promise, written } = run(session, [null, "WRONG", null, "ABCDE"]);
		await promise;
		expect(session.submitted).toEqual(["WRONG", "ABCDE"]);
		expect(written).toEqual(["eyJ.refresh.token"]);
	});

	test("shared_secret: TOTP at start, no Steam Guard prompt", async () => {
		const session = new FakeSession([EAuthSessionGuardType.DeviceCode]);
		const { promise, written } = run(session, [], { totp: () => "TOTPX" });
		await promise;
		expect(session.started[0]?.steamGuardCode).toBe("TOTPX");
		expect(written).toEqual(["eyJ.refresh.token"]);
	});

	test("no code and no approval → timeout, nothing stored", async () => {
		const session = new FakeSession([EAuthSessionGuardType.EmailCode]);
		const { promise, written } = run(session, [], { timeoutMs: 20 });
		await expect(promise).rejects.toThrow("login timed out");
		expect(session.cancelled).toBe(true);
		expect(written).toEqual([]);
	});

	test("Steam's own timeout and errors fail the login", async () => {
		const session = new FakeSession([EAuthSessionGuardType.DeviceConfirmation]);
		const { promise, written } = run(session, []);
		setTimeout(() => session.emit("timeout"), 5);
		await expect(promise).rejects.toThrow("login timed out");
		expect(written).toEqual([]);
		const broken = new FakeSession([EAuthSessionGuardType.DeviceConfirmation]);
		const second = run(broken, []);
		setTimeout(() => broken.emit("error", new Error("RateLimitExceeded")), 5);
		await expect(second.promise).rejects.toThrow("RateLimitExceeded");
	});
});
