// Discord REST client for register.ts only (the running bot never calls Discord).
// Signs in with a bot token, or swaps the application's client secret for a
// bearer token (client credentials, scope applications.commands.update).
// Waits out a 429 up to three times. Credentials never appear in errors.
import { setTimeout as wait } from "node:timers/promises";

import { type DiscordApi, DiscordApiError } from "./register-sync";
import type { RegisterAuth } from "./register-target";

const DISCORD_API = "https://discord.com/api/v10";
const MAX_RETRIES = 3;
const MAX_WAIT_MS = 15_000;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

async function authorization(
	auth: RegisterAuth,
	appId: string,
	fetchImpl: FetchLike
): Promise<string> {
	if (auth.kind === "bot") {
		return `Bot ${auth.token}`;
	}
	const res = await fetchImpl(`${DISCORD_API}/oauth2/token`, {
		body: new URLSearchParams({
			grant_type: "client_credentials",
			scope: "applications.commands.update guilds",
		}),
		headers: {
			Authorization: `Basic ${btoa(`${appId}:${auth.secret}`)}`,
			"Content-Type": "application/x-www-form-urlencoded",
		},
		method: "POST",
	});
	const body = (await res.json().catch(() => ({}))) as {
		access_token?: string;
		error?: string;
	};
	if (!(res.ok && body.access_token)) {
		throw new DiscordApiError(
			res.status,
			undefined,
			`Discord refused the client secret (${res.status} ${body.error ?? ""}).`.trim()
		);
	}
	return `Bearer ${body.access_token}`;
}

/** Seconds Discord asks to wait after a 429, as milliseconds (1 s when absent). */
function retryAfterMs(json: unknown): number {
	const after = Number((json as { retry_after?: number } | null)?.retry_after);
	return Math.min(MAX_WAIT_MS, Number.isFinite(after) ? after * 1000 : 1000);
}

/** An error's JSON; null when it is something else, like a proxy's HTML page. */
function errorJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

function apiError(
	status: number,
	json: unknown,
	text: string,
	what: string
): DiscordApiError {
	const err = json as { code?: number; message?: string } | null;
	return new DiscordApiError(
		status,
		err?.code,
		`Discord answered ${status} on ${what}: ${(err?.message ?? text).slice(0, 300)}`
	);
}

export async function createDiscordApi(
	auth: RegisterAuth,
	appId: string,
	fetchImpl: FetchLike = fetch,
	sleep: (ms: number) => Promise<unknown> = (ms) => wait(ms)
): Promise<DiscordApi> {
	const header = await authorization(auth, appId, fetchImpl);

	async function call(
		method: string,
		path: string,
		body: unknown,
		attempt: number
	): Promise<unknown> {
		const res = await fetchImpl(`${DISCORD_API}${path}`, {
			body: body === undefined ? undefined : JSON.stringify(body),
			headers:
				body === undefined
					? { Authorization: header }
					: { Authorization: header, "Content-Type": "application/json" },
			method,
		});
		const text = await res.text();
		if (res.ok) {
			return text ? JSON.parse(text) : null;
		}
		const json = errorJson(text);
		if (res.status === 429 && attempt < MAX_RETRIES) {
			await sleep(retryAfterMs(json));
			return call(method, path, body, attempt + 1);
		}
		throw apiError(res.status, json, text, `${method} ${path}`);
	}

	return {
		get: (path) => call("GET", path, undefined, 0),
		put: (path, body) => call("PUT", path, body, 0),
	};
}
