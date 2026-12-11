// One-off bootstrap, run on a TRUSTED machine (or interactively in the
// container): logs in with the password and a Steam Guard code, stores only
// the refresh token in DATA_DIR, logs off. The running bot then needs
// neither the password nor shared_secret (token-only mode):
//
//   cd apps/trade-bot && STEAM_ACCOUNT_NAME=hypebot DATA_DIR=./data bun run login
//   docker compose run --rm -it trade-bot bun run login
//
// The password and the code are prompted (never echoed, never logged);
// STEAM_PASSWORD / STEAM_SHARED_SECRET from the environment are used when set.
import type { EventEmitter } from "node:events";
import { createInterface } from "node:readline";

import SteamTotp from "steam-totp";
import SteamUser from "steam-user";

import { LOGIN_STEAM_USER_OPTIONS } from "./steam-options";
import type { TokenStore } from "./token-store";
import { createTokenStore } from "./token-store";

/** The steam-user surface the bootstrap needs (faked in tests). */
export interface LoginClient extends EventEmitter {
	logOff: () => void;
	logOn: (details: {
		accountName: string;
		password: string;
		twoFactorCode?: string;
	}) => void;
}

export function runLogin(options: {
	accountName: string;
	client: LoginClient;
	/** Steam Guard mobile code (TOTP from shared_secret, or typed by the operator). */
	code: () => Promise<string>;
	password: string;
	timeoutMs?: number;
	tokens: TokenStore;
}): Promise<void> {
	const { client } = options;
	return new Promise<void>((resolve, reject) => {
		const timer = setTimeout(
			() => fail(new Error("login timed out")),
			options.timeoutMs ?? 120_000
		);
		const done = () => {
			clearTimeout(timer);
			client.removeAllListeners();
			client.logOff();
		};
		const fail = (error: Error) => {
			done();
			reject(error);
		};
		client.on(
			"steamGuard",
			(domain: string | null, callback: (code: string) => void) => {
				if (domain) {
					fail(
						new Error(
							"email Steam Guard: the bot account needs the mobile authenticator"
						)
					);
					return;
				}
				options.code().then(callback, (error: unknown) => fail(error as Error));
			}
		);
		client.on("refreshToken", (token: string) => {
			try {
				options.tokens.write(token);
			} catch (error) {
				fail(error as Error);
				return;
			}
			done();
			resolve();
		});
		client.on("error", (error: Error) => fail(error));
		client.logOn({
			accountName: options.accountName,
			password: options.password,
		});
	});
}

/** Read a line without echoing it (password / code). */
function askHidden(question: string): Promise<string> {
	return new Promise((resolve) => {
		const rl = createInterface({
			input: process.stdin,
			output: process.stdout,
			terminal: true,
		});
		const output = rl as unknown as { _writeToOutput?: (s: string) => void };
		rl.question(question, (answer) => {
			rl.close();
			process.stdout.write("\n");
			resolve(answer.trim());
		});
		output._writeToOutput = () => {
			// muted: nothing typed is echoed
		};
	});
}

async function main(): Promise<void> {
	const accountName = process.env.STEAM_ACCOUNT_NAME;
	if (!accountName) {
		console.error("STEAM_ACCOUNT_NAME is required");
		process.exit(78);
	}
	const dataDir = process.env.DATA_DIR ?? "./data";
	if (dataDir === "none") {
		console.error("DATA_DIR=none cannot store a refresh token");
		process.exit(78);
	}
	const password =
		process.env.STEAM_PASSWORD ||
		(await askHidden(`Steam password for ${accountName}: `));
	const sharedSecret = process.env.STEAM_SHARED_SECRET;
	const client = new SteamUser({
		...LOGIN_STEAM_USER_OPTIONS,
	}) as unknown as LoginClient;
	try {
		await runLogin({
			accountName,
			client,
			code: () =>
				sharedSecret
					? Promise.resolve(SteamTotp.generateAuthCode(sharedSecret))
					: askHidden("Steam Guard code from the mobile app: "),
			password,
			tokens: createTokenStore(dataDir),
		});
		console.log(`Refresh token stored in ${dataDir}/refresh-token (0600).`);
		console.log(
			"Remove STEAM_PASSWORD / STEAM_SHARED_SECRET from the bot host: the bot runs token-only."
		);
		process.exit(0);
	} catch (error) {
		console.error(`Login failed: ${(error as Error).message}`);
		process.exit(1);
	}
}

if (import.meta.main) {
	main();
}
