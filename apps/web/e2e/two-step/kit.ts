// What the two-step sign-in walk needs besides a browser: the real server
// script, sessions minted on demand, the codes an authenticator app would
// show, a passkey device, and one screenshot per theme and width.
import { spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { type BrowserContext, expect, type Page } from "@playwright/test";

import { AUTH_DIR, BASE_URL, SCREENSHOT_DIR, WEB_DIR } from "../env";

const SERVER_DIR = join(WEB_DIR, "..", "server");
const SHOTS = join(SCREENSHOT_DIR, "two-step");
/** API servers follow a change of the rule within 30 seconds. */
const POLICY_WAIT_MS = 60_000;
const STEP_MS = 30_000;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const SPACES = /\s/g;

const SIZES = {
	"390": { height: 844, width: 390 },
	"1440": { height: 900, width: 1440 },
} as const;

/** The demo database for a few lines of server code; `user` is KEY's. */
const PRELUDE = `
	const { ENV } = await import("./src/env.server");
	const { assertTestSessionsAllowed } = await import(
		"./src/scripts/lib/test-session"
	);
	assertTestSessionsAllowed(ENV);
	const db = await import("@hype/db");
	const { DEMO_PEOPLE, demoSteamId } = await import(
		"./src/scripts/seed-demo/data"
	);
	await db.createDb(ENV);
	const index = DEMO_PEOPLE.findIndex((p) => p.key === process.env.KEY);
	const user = await db.UserModel.findOne({ steamId: demoSteamId(index) });
`;
const END = `
	await db.mongoose.disconnect();
	process.exit(0);
`;
const CONFIRM_EMAIL = `
	const address = process.env.ADDRESS;
	await db.ProfileModel.updateOne(
		{ userId: user._id },
		{ $set: { contactEmail: address } }
	);
	await db.EmailAddressModel.updateOne(
		{ userId: user._id },
		{ $set: { address, verifiedAt: new Date() } },
		{ upsert: true }
	);
`;
const READ_CODE = `
	const mail = await db.EmailOutboxModel.findOne({
		kind: "two-step-setup",
		userId: user._id,
	}).sort({ createdAt: -1 });
	console.log("code=" + mail?.data.code);
`;
const AGE_SESSIONS = `
	await db.SessionModel.collection.updateMany(
		{ userId: user._id },
		{ $set: { createdAt: new Date(Date.now() - 60 * 60_000) } }
	);
`;
const MAILED_CODE = /code=([A-Z0-9]{5}-[A-Z0-9]{5})/;

function inServer(
	what: string,
	args: readonly string[],
	extra: Record<string, string> = {}
): string {
	const result = spawnSync("bun", args, {
		cwd: SERVER_DIR,
		encoding: "utf8",
		env: { ...process.env, ...extra, HYPE_TEST_SESSIONS: "true" },
	});
	if (result.status !== 0) {
		throw new Error(`${what}: ${result.stdout}${result.stderr}`);
	}
	return result.stdout;
}

/** Runs a few lines of server code against the demo database. */
export const inDatabase = (
	what: string,
	code: string,
	extra: Record<string, string>
) => inServer(what, ["-e", `${PRELUDE}${code}${END}`], extra);

/** Gives a demo account a contact email that it has confirmed. */
export const confirmEmail = (key: string, address: string): string =>
	inDatabase("confirm an email", CONFIRM_EMAIL, { ADDRESS: address, KEY: key });

/** The code in the last setup mail to a demo account. */
export function mailedCode(key: string): string {
	const said = inDatabase("read the mail", READ_CODE, { KEY: key });
	const code = MAILED_CODE.exec(said)?.[1];
	if (!code) {
		throw new Error(`no setup mail for ${key}: ${said}`);
	}
	return code;
}

/** As if the demo account had signed in with Steam an hour ago. */
export const ageSessions = (key: string): string =>
	inDatabase("age the sessions", AGE_SESSIONS, { KEY: key });

const serverScript = (name: string, args: readonly string[]): string =>
	inServer(`${name} ${args[0]}`, [`src/scripts/${name}.ts`, ...args]);

/** The script an owner runs on the server (scripts/two-step.ts), for real. */
export const twoStepScript = (...args: string[]): string =>
	serverScript("two-step", [...args, "--write"]);

/** A new Steam sign-in of a demo account on this browser. */
export async function signIn(context: BrowserContext, key: string) {
	mkdirSync(AUTH_DIR, { recursive: true });
	const out = join(AUTH_DIR, `two-step-${key}.json`);
	serverScript("test-session", [
		"--user",
		key,
		"--format",
		"storage-state",
		"--origin",
		BASE_URL,
		"--out",
		out,
	]);
	await context.clearCookies();
	const { cookies } = JSON.parse(readFileSync(out, "utf8")) as {
		cookies: Parameters<BrowserContext["addCookies"]>[0];
	};
	await context.addCookies(cookies);
}

/** What the site says about this session: a state, or "signed out". */
async function stateOf(page: Page): Promise<string> {
	const res = await page.request.get("/api/core/me");
	if (!res.ok()) {
		return res.status() === 401 ? "signed out" : `http ${res.status()}`;
	}
	const body = (await res.json()) as { twoStep?: { state: string } } | null;
	return body ? (body.twoStep?.state ?? "no rule") : "signed out";
}

export const expectState = (page: Page, state: string) =>
	expect
		.poll(() => stateOf(page), { intervals: [1000], timeout: POLICY_WAIT_MS })
		.toBe(state);

function fromBase32(text: string): Buffer {
	const bits = [...text.replace(SPACES, "")]
		.map((char) => BASE32.indexOf(char).toString(2).padStart(5, "0"))
		.join("");
	const bytes = bits.match(/.{8}/g) ?? [];
	return Buffer.from(bytes.map((byte) => Number.parseInt(byte, 2)));
}

/** An authenticator app (RFC 6238), written apart from the server's own. */
export class AuthenticatorApp {
	private readonly secret: Buffer;
	private last = 0;

	constructor(key: string) {
		this.secret = fromBase32(key);
	}

	/** A code not used before: waits for the next one when it has to. */
	async code(): Promise<string> {
		let step = Math.floor(Date.now() / STEP_MS);
		if (step <= this.last) {
			step = this.last + 1;
			await sleep(step * STEP_MS - Date.now() + 500);
		}
		this.last = step;
		const counter = Buffer.alloc(8);
		counter.writeBigUInt64BE(BigInt(step));
		const mac = createHmac("sha1", this.secret).update(counter).digest();
		const offset = mac.readUInt8(19) % 16;
		const number = (mac.readUInt32BE(offset) % 2 ** 31) % 1_000_000;
		return String(number).padStart(6, "0");
	}
}

/** A device with a fingerprint reader that always says yes. */
export async function addPasskeyDevice(page: Page) {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send("WebAuthn.enable");
	await cdp.send("WebAuthn.addVirtualAuthenticator", {
		options: {
			automaticPresenceSimulation: true,
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true,
			protocol: "ctap2",
			transport: "internal",
		},
	});
}

/** The page as it is now, light and dark, on a desktop and on a phone. */
export async function shoot(page: Page, name: string) {
	mkdirSync(SHOTS, { recursive: true });
	const before = page.viewportSize() ?? SIZES["1440"];
	for (const theme of ["dark", "light"] as const) {
		// As another tab would tell it: the page keeps its state. Told again until
		// it listens, for a page that has only just loaded.
		await expect(async () => {
			await page.evaluate((value) => {
				window.localStorage.setItem("theme", value);
				window.dispatchEvent(
					new StorageEvent("storage", { key: "theme", newValue: value })
				);
			}, theme);
			await expect(page.locator("html")).toHaveClass(new RegExp(theme), {
				timeout: 1000,
			});
		}).toPass({ timeout: 15_000 });
		for (const [width, size] of Object.entries(SIZES)) {
			await page.setViewportSize(size);
			await page.waitForTimeout(400);
			await page.screenshot({
				animations: "disabled",
				path: join(SHOTS, `${name}-${theme}-${width}.png`),
			});
		}
	}
	await page.setViewportSize(before);
}
