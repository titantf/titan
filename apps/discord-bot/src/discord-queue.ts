// Discord REST calls with the bot token for the presence service's community
// logs (guild-logs.ts, starboard.ts, honeypot.ts). Calls to one route go out
// one at a time: when Discord says a bucket is empty (X-RateLimit-Remaining 0)
// the next call waits for its reset, and a 429 waits retry_after and tries
// again, up to three times. A global 429 holds every route. A burst (a raid
// filling the member log) waits in line; past MAX_QUEUED calls on one route
// the newest are dropped and counted in one log line. It never throws: a
// failure is an answer with status 0. The token is never logged.

const DISCORD_API = "https://discord.com/api/v10";
const TIMEOUT_MS = 10_000;
const MAX_RETRIES = 3;
const MAX_WAIT_MS = 60_000;
/** Calls waiting on one route before new ones are dropped. */
export const MAX_QUEUED = 100;
const ID_SEGMENT = /\/\d{15,22}/g;
const MAJOR = /^\/(channels|guilds|webhooks)\/\d{15,22}/;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface DiscordCall {
	body?: unknown;
	method: "DELETE" | "GET" | "PATCH" | "POST" | "PUT";
	path: string;
	/** Shown in the server's audit log (X-Audit-Log-Reason). */
	reason?: string;
}

export interface DiscordAnswer {
	json: unknown;
	/** The HTTP status, or 0 when the call failed or was dropped. */
	status: number;
}

export type DiscordSend = (call: DiscordCall) => Promise<DiscordAnswer>;

/** `send`, with a wait until no call is left, nor one that follows from it. */
export function trackSend(send: DiscordSend): {
	idle: () => Promise<void>;
	send: DiscordSend;
} {
	const open = new Set<Promise<DiscordAnswer>>();
	return {
		async idle() {
			while (open.size > 0) {
				// biome-ignore lint/performance/noAwaitInLoops: one call can bring the next
				await Promise.allSettled([...open]);
				// Whoever waited for the answer runs first.
				await new Promise((resolve) => setTimeout(resolve, 0));
			}
		},
		send(call) {
			const answer: Promise<DiscordAnswer> = send(call).finally(() => {
				open.delete(answer);
			});
			open.add(answer);
			return answer;
		},
	};
}

export interface DiscordQueueDeps {
	fetch?: FetchLike;
	log: (line: string) => void;
	now?: () => number;
	sleep?: (ms: number) => Promise<unknown>;
	token: string;
}

/** The rate limit route: the method and path, ids kept only for the major part. */
export function routeKey(method: string, path: string): string {
	const bare = path.split("?")[0] ?? path;
	const major = MAJOR.exec(bare)?.[0] ?? "";
	return `${method} ${major}${bare.slice(major.length).replace(ID_SEGMENT, "/:id")}`;
}

interface Route {
	queued: number;
	resetAt: number;
	tail: Promise<unknown>;
}

const seconds = (value: unknown): number | null => {
	const n = Number(value);
	return value !== null && value !== "" && Number.isFinite(n) && n >= 0
		? n
		: null;
};

const parseJson = (text: string): unknown => {
	try {
		return text ? JSON.parse(text) : null;
	} catch {
		return null;
	}
};

export function createDiscordQueue(deps: DiscordQueueDeps): DiscordSend {
	const fetchImpl = deps.fetch ?? fetch;
	const now = deps.now ?? Date.now;
	const sleep =
		deps.sleep ??
		((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
	const routes = new Map<string, Route>();
	let globalUntil = 0;
	let dropped = 0;

	const waitUntil = async (at: number) => {
		const ms = Math.min(at - now(), MAX_WAIT_MS);
		if (ms > 0) {
			await sleep(ms);
		}
	};

	async function once(call: DiscordCall): Promise<Response | null> {
		const headers: Record<string, string> = {
			Authorization: `Bot ${deps.token}`,
		};
		if (call.body !== undefined) {
			headers["Content-Type"] = "application/json";
		}
		if (call.reason) {
			headers["X-Audit-Log-Reason"] = encodeURIComponent(
				call.reason.slice(0, 400)
			);
		}
		try {
			return await fetchImpl(`${DISCORD_API}${call.path}`, {
				body: call.body === undefined ? undefined : JSON.stringify(call.body),
				headers,
				method: call.method,
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
		} catch {
			return null;
		}
	}

	async function run(call: DiscordCall, route: Route): Promise<DiscordAnswer> {
		for (let attempt = 0; ; attempt += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one call at a time per route
			await waitUntil(Math.max(route.resetAt, globalUntil));
			const res = await once(call);
			if (!res) {
				return { json: null, status: 0 };
			}
			const json = parseJson(await res.text().catch(() => ""));
			noteRemaining(res, route);
			if (res.status !== 429) {
				return { json, status: res.status };
			}
			noteRetryAfter(res, json, route);
			if (attempt >= MAX_RETRIES) {
				return { json, status: 429 };
			}
		}
	}

	/** An empty route bucket waits until Discord says it refills. */
	function noteRemaining(res: Response, route: Route): void {
		const remaining = seconds(res.headers.get("x-ratelimit-remaining"));
		const resetAfter = seconds(res.headers.get("x-ratelimit-reset-after"));
		if (remaining === 0 && resetAfter !== null) {
			route.resetAt = now() + resetAfter * 1000;
		}
	}

	/**
	 * A 429 holds its route, or every route when Discord says it is global. One
	 * without JSON comes from the guard in front of Discord's API: it is for
	 * every route, and its wait is in the header only.
	 */
	function noteRetryAfter(res: Response, json: unknown, route: Route): void {
		const body = json as { global?: unknown; retry_after?: unknown } | null;
		const header = seconds(res.headers.get("retry-after"));
		const after = (seconds(body?.retry_after) ?? header ?? 1) * 1000;
		if (!body || body.global === true) {
			globalUntil = now() + after;
		} else {
			route.resetAt = Math.max(route.resetAt, now() + after);
		}
	}

	return (call) => {
		const key = routeKey(call.method, call.path);
		const route = routes.get(key) ?? {
			queued: 0,
			resetAt: 0,
			tail: Promise.resolve(),
		};
		routes.set(key, route);
		if (route.queued >= MAX_QUEUED) {
			dropped += 1;
			if (dropped === 1 || dropped % 100 === 0) {
				deps.log(
					`presence: warning: Discord calls are backed up; ${dropped} dropped so far`
				);
			}
			return Promise.resolve({ json: null, status: 0 });
		}
		route.queued += 1;
		const answer = route.tail.then(() => run(call, route));
		route.tail = answer.finally(() => {
			route.queued -= 1;
		});
		return answer;
	};
}
