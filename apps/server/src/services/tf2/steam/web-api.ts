// The only two Steam Web API calls the site's TF2 tools make, both documented
// by Valve: a player's TF2 backpack (IEconItems_440/GetPlayerItems) and a
// custom profile name to its SteamID64 (ISteamUser/ResolveVanityURL). Every
// request goes to api.steampowered.com and nowhere else, never follows a
// redirect, has a time limit and a size limit. The key rides in the query
// string, so no request URL, fetch error or Steam text leaves this module:
// every failure becomes a Tf2SteamError with a fixed message.

import {
	isTf2SteamError,
	steamNotConfigured,
	steamRateLimited,
	steamUnavailable,
} from "./errors";

export const STEAM_API_ORIGIN = "https://api.steampowered.com";
export const PLAYER_ITEMS_PATH = "/IEconItems_440/GetPlayerItems/v1/";
export const RESOLVE_VANITY_PATH = "/ISteamUser/ResolveVanityURL/v1/";

const DEFAULT_TIMEOUT_MS = 8000;
/** A full 4,000 item backpack is about 3 MB of JSON; anything far larger is not a backpack. */
const DEFAULT_MAX_BYTES = 16 * 1024 * 1024;
/** Back-off after a 429 that does not say how long to wait. */
const DEFAULT_BACKOFF_MS = 60_000;
const MAX_BACKOFF_MS = 10 * 60_000;
/** After this many failed calls in a row, Steam is left alone for a while. */
const FAILURES_BEFORE_PAUSE = 3;
/** How long Steam is left alone, and the retry time a failed read names. */
export const STEAM_RETRY_MS = 30_000;

const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_TOO_MANY_REQUESTS = 429;

export interface SteamWebApiOptions {
	fetch?: typeof fetch;
	/** The Steam Web API key, read on every call; undefined or empty when none is set. */
	key: () => string | undefined;
	/** The most bytes of one answer that are read. */
	maxBytes?: number;
	/** Milliseconds since the epoch; Date.now by default. */
	now?: () => number;
	/** How long one call may take, body included. */
	timeoutMs?: number;
}

export interface SteamWebApi {
	/** True when a key is set. */
	configured: () => boolean;
	/** The GetPlayerItems answer as Steam sent it. */
	playerItems: (steamId: string) => Promise<unknown>;
	/** The ResolveVanityURL answer as Steam sent it. */
	resolveVanity: (name: string) => Promise<unknown>;
}

/** The JSON in text, or undefined when it is not JSON. */
export function parseJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		// Not JSON: undefined tells the caller there is no answer to read.
	}
}

/** True for a body Steam's item server wrote: { result: { status } }, also sent with HTTP errors. */
function hasResultStatus(body: unknown): boolean {
	const result = (body as { result?: { status?: unknown } } | null | undefined)
		?.result;
	return typeof result?.status === "number";
}

/** How long a 429 asks to wait. */
export function retryDelay(response: Response): number {
	const seconds = Number(response.headers.get("retry-after"));
	if (Number.isFinite(seconds) && seconds > 0) {
		return Math.min(seconds * 1000, MAX_BACKOFF_MS);
	}
	return DEFAULT_BACKOFF_MS;
}

/** The body as text, or null when it is longer than maxBytes. */
export async function readCapped(
	response: Response,
	maxBytes: number
): Promise<string | null> {
	if (Number(response.headers.get("content-length")) > maxBytes) {
		await response.body?.cancel();
		return null;
	}
	if (!response.body) {
		return "";
	}
	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let text = "";
	let bytes = 0;
	let chunk = await reader.read();
	while (!chunk.done) {
		bytes += chunk.value.byteLength;
		if (bytes > maxBytes) {
			break;
		}
		text += decoder.decode(chunk.value, { stream: true });
		// biome-ignore lint/performance/noAwaitInLoops: a stream is read chunk by chunk
		chunk = await reader.read();
	}
	if (!chunk.done) {
		await reader.cancel();
		return null;
	}
	return text + decoder.decode();
}

export function createSteamWebApi({
	fetch: fetchImpl = fetch,
	key,
	maxBytes = DEFAULT_MAX_BYTES,
	now = Date.now,
	timeoutMs = DEFAULT_TIMEOUT_MS,
}: SteamWebApiOptions): SteamWebApi {
	/** Set by a 429: Steam said to wait. */
	let limitedUntil = 0;
	/** Set after several failures in a row. */
	let pausedUntil = 0;
	let failures = 0;

	function failed(message: string) {
		failures += 1;
		if (failures >= FAILURES_BEFORE_PAUSE) {
			pausedUntil = now() + STEAM_RETRY_MS;
		}
		return steamUnavailable(message, new Date(now() + STEAM_RETRY_MS));
	}

	async function send(url: URL): Promise<{ response: Response; text: string }> {
		const signal = AbortSignal.timeout(timeoutMs);
		try {
			const response = await fetchImpl(url, {
				headers: { accept: "application/json" },
				redirect: "error",
				signal,
			});
			const text = await readCapped(response, maxBytes);
			if (text === null) {
				throw failed("Steam sent an answer that is too large to read");
			}
			return { response, text };
		} catch (error) {
			if (isTf2SteamError(error)) {
				throw error;
			}
			// The fetch error is not kept as a cause: its text can hold the
			// request URL, and the URL holds the key.
			throw failed(
				signal.aborted
					? `Steam did not answer within ${timeoutMs / 1000} s`
					: "Steam could not be reached"
			);
		}
	}

	async function call(
		path: string,
		params: Record<string, string>
	): Promise<unknown> {
		const apiKey = key();
		if (!apiKey) {
			throw steamNotConfigured();
		}
		if (now() < limitedUntil) {
			throw steamRateLimited(new Date(limitedUntil));
		}
		if (now() < pausedUntil) {
			throw steamUnavailable(
				"Steam is not answering; try again shortly",
				new Date(pausedUntil)
			);
		}
		const url = new URL(path, STEAM_API_ORIGIN);
		url.search = new URLSearchParams({ ...params, key: apiKey }).toString();
		const { response, text } = await send(url);
		const body = parseJson(text);
		if (!(response.ok || hasResultStatus(body))) {
			if (response.status === HTTP_TOO_MANY_REQUESTS) {
				limitedUntil = now() + retryDelay(response);
				throw steamRateLimited(new Date(limitedUntil));
			}
			if (
				response.status === HTTP_UNAUTHORIZED ||
				response.status === HTTP_FORBIDDEN
			) {
				throw steamNotConfigured("Steam refused the server's API key");
			}
			throw failed(`Steam answered with HTTP ${response.status}`);
		}
		if (body === undefined) {
			throw failed("Steam sent an answer that is not JSON");
		}
		failures = 0;
		return body;
	}

	return {
		configured: () => Boolean(key()),
		playerItems: (steamId) => call(PLAYER_ITEMS_PATH, { steamid: steamId }),
		resolveVanity: (name) =>
			call(RESOLVE_VANITY_PATH, { url_type: "1", vanityurl: name }),
	};
}
