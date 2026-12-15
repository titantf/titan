// Refresh token bootstrap without a terminal (steam-session, SteamClient
// platform), for hosts where `bun run login` cannot prompt. Every Steam Guard
// type works: approve the sign-in in the Steam mobile app, or put the emailed /
// mobile code in STEAM_GUARD_CODE_FILE, or set STEAM_SHARED_SECRET(_FILE).
// Stores only the refresh token in DATA_DIR; the running bot never needs the
// password:
//
//   docker compose run --rm trade-bot bun run login:session
//
// Secrets come from files (STEAM_PASSWORD_FILE, STEAM_SHARED_SECRET_FILE) or
// the environment, and are never printed.
import { existsSync, readFileSync, rmSync } from "node:fs";

import {
	EAuthSessionGuardType,
	EAuthTokenPlatformType,
	LoginSession,
} from "steam-session";
import SteamTotp from "steam-totp";

import { sleep } from "./backoff";
import { createTokenStore, type TokenStore } from "./token-store";

/** The steam-session surface the bootstrap needs (faked in tests). */
export interface SessionLike {
	cancelLoginAttempt: () => void;
	loginTimeout: number;
	off: (event: string, listener: (...args: never[]) => void) => unknown;
	once: (event: string, listener: (...args: never[]) => void) => unknown;
	refreshToken: string;
	startWithCredentials: (details: {
		accountName: string;
		password: string;
		steamGuardCode?: string;
	}) => Promise<{
		actionRequired: boolean;
		validActions?: { detail?: string; type: EAuthSessionGuardType }[];
	}>;
	submitSteamGuardCode: (code: string) => Promise<void>;
}

const GUARD_NAMES: Record<number, string> = {
	[EAuthSessionGuardType.DeviceCode]: "code from the Steam mobile app",
	[EAuthSessionGuardType.DeviceConfirmation]:
		"approve the sign-in in the Steam mobile app",
	[EAuthSessionGuardType.EmailCode]: "code sent by email",
	[EAuthSessionGuardType.EmailConfirmation]: "confirmation link sent by email",
	[EAuthSessionGuardType.MachineToken]: "machine token",
	[EAuthSessionGuardType.None]: "none",
};

const CODE_TYPES = new Set<number>([
	EAuthSessionGuardType.DeviceCode,
	EAuthSessionGuardType.EmailCode,
]);

export async function runSessionLogin(options: {
	accountName: string;
	/** Next Steam Guard code from the operator (null: none yet). */
	readCode: () => string | null;
	log: (line: string) => void;
	password: string;
	pollMs?: number;
	session: SessionLike;
	/** TOTP from shared_secret, when the host has it. */
	totp?: () => string;
	timeoutMs?: number;
	tokens: TokenStore;
}): Promise<void> {
	const { session, log } = options;
	const timeoutMs = options.timeoutMs ?? 10 * 60_000;
	session.loginTimeout = timeoutMs;
	let settled = false;
	const outcome = new Promise<void>((resolve, reject) => {
		session.once("authenticated", () => {
			settled = true;
			resolve();
		});
		session.once("timeout", () => {
			settled = true;
			reject(new Error("login timed out (nobody approved or sent a code)"));
		});
		session.once("error", (error: Error) => {
			settled = true;
			reject(error);
		});
	});
	// Keep the rejection handled while the code loop runs.
	outcome.catch(() => undefined);

	const start = await session.startWithCredentials({
		accountName: options.accountName,
		password: options.password,
		steamGuardCode: options.totp?.(),
	});
	if (start.actionRequired) {
		const actions = start.validActions ?? [];
		log(
			`Steam Guard needed; Steam accepts: ${actions
				.map((a) => GUARD_NAMES[a.type] ?? `type ${a.type}`)
				.join(", ")}`
		);
		if (actions.some((a) => CODE_TYPES.has(a.type))) {
			await submitCodes({
				deadline: Date.now() + timeoutMs,
				done: () => settled,
				log,
				pollMs: options.pollMs ?? 3000,
				readCode: options.readCode,
				session,
			});
		}
	}
	await outcome;
	options.tokens.write(session.refreshToken);
}

/** Submit operator codes until one works, the login settles, or the deadline. */
async function submitCodes(o: {
	deadline: number;
	done: () => boolean;
	log: (line: string) => void;
	pollMs: number;
	readCode: () => string | null;
	session: SessionLike;
}): Promise<void> {
	while (!o.done() && Date.now() < o.deadline) {
		const code = o.readCode();
		if (code) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one code at a time
				await o.session.submitSteamGuardCode(code);
				return;
			} catch (error) {
				o.log(
					`Steam rejected that code (${(error as Error).message}); waiting for another`
				);
			}
		}
		await sleep(o.pollMs);
	}
	if (!o.done()) {
		o.session.cancelLoginAttempt();
		throw new Error("login timed out (no Steam Guard code arrived)");
	}
}

function secret(name: string): string | undefined {
	const file = process.env[`${name}_FILE`];
	if (process.env[name]) {
		return process.env[name];
	}
	return file ? readFileSync(file, "utf8").trim() : undefined;
}

async function main(): Promise<void> {
	const accountName = process.env.STEAM_ACCOUNT_NAME;
	const password = secret("STEAM_PASSWORD");
	if (!(accountName && password)) {
		console.error(
			"STEAM_ACCOUNT_NAME and STEAM_PASSWORD (or STEAM_PASSWORD_FILE) are required"
		);
		process.exit(78);
	}
	const dataDir = process.env.DATA_DIR ?? "./data";
	if (dataDir === "none") {
		console.error("DATA_DIR=none cannot store a refresh token");
		process.exit(78);
	}
	const sharedSecret = secret("STEAM_SHARED_SECRET");
	const codeFile = process.env.STEAM_GUARD_CODE_FILE;
	let lastCode: string | null = null;
	try {
		await runSessionLogin({
			accountName,
			log: (line) => console.log(line),
			password,
			readCode: () => {
				if (!(codeFile && existsSync(codeFile))) {
					return null;
				}
				const code = readFileSync(codeFile, "utf8").trim().toUpperCase();
				rmSync(codeFile, { force: true });
				if (!code || code === lastCode) {
					return null;
				}
				lastCode = code;
				return code;
			},
			session: new LoginSession(
				EAuthTokenPlatformType.SteamClient
			) as unknown as SessionLike,
			tokens: createTokenStore(dataDir),
			totp: sharedSecret
				? () => SteamTotp.generateAuthCode(sharedSecret)
				: undefined,
		});
		console.log(`Refresh token stored in ${dataDir}/refresh-token (0600).`);
		process.exit(0);
	} catch (error) {
		console.error(`Login failed: ${(error as Error).message}`);
		process.exit(1);
	}
}

if (import.meta.main) {
	main();
}
