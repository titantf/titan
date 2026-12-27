// The interaction webhook: how the bot changes a reply it deferred ("thinking").
// It needs no bot token, the interaction's own token (valid 15 minutes) is the
// credential, so a URL made here is never logged.
import type { Interaction } from "./interaction";

export const DISCORD_API = "https://discord.com/api/v10";
/** Interaction tokens are URL-safe; anything else is not put into a URL. */
const TOKEN_RE = /^[A-Za-z0-9._~-]{16,1000}$/;
const SNOWFLAKE = /^\d{15,22}$/;
const ATTEMPTS = 4;
/** Discord may not know the deferred reply yet when the edit arrives. */
const NOT_YET_MS = 600;
const MAX_RETRY_AFTER_MS = 5000;
/**
 * A stopping bot waits this long for the replies on their way, then tells the
 * rest what happened. With the 3 s index.ts gives open requests, both fit in
 * the 10 s Docker leaves a container before it kills it.
 */
const SETTLE_MS = 3500;
const LAST_WORD_MS = 2500;

export interface WebhookDeps {
	apiBase?: string;
	fetch?: typeof fetch;
	sleep?: (ms: number) => Promise<void>;
}

class DiscordError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "DiscordError";
	}
}

export async function retryAfterMs(res: Response): Promise<number> {
	const header = Number(res.headers.get("retry-after"));
	let seconds = Number.isFinite(header) && header > 0 ? header : 1;
	try {
		const body = (await res.json()) as { retry_after?: unknown };
		if (typeof body.retry_after === "number" && body.retry_after > 0) {
			seconds = body.retry_after;
		}
	} catch {
		// The header is enough.
	}
	return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
}

/** An interaction whose reply can be deferred and edited later. */
export type Deferrable = Interaction & {
	application_id: string;
	token: string;
};

export const canDefer = (i: Interaction): i is Deferrable =>
	typeof i.token === "string" &&
	TOKEN_RE.test(i.token) &&
	typeof i.application_id === "string" &&
	SNOWFLAKE.test(i.application_id);

/** `send()`, or null when Discord was not reached or gave no answer in time. */
async function answerOf(
	send: () => Promise<Response>
): Promise<Response | null> {
	try {
		return await send();
	} catch {
		// Dropped on purpose: a fetch error can name the URL, and so the token.
		return null;
	}
}

/**
 * Replaces the deferred reply of `i`, retrying what Discord says is worth
 * retrying and a connection that broke: the member is left on "thinking"
 * otherwise. Setting the same reply twice does no harm. A plain object is sent as JSON, a form as it is (files). `body`
 * is called once per attempt: a form can be read only once.
 */
export async function editReply(
	i: Deferrable,
	body: () => FormData | Record<string, unknown>,
	deps: WebhookDeps = {}
): Promise<void> {
	const url = `${deps.apiBase ?? DISCORD_API}/webhooks/${i.application_id}/${i.token}/messages/@original`;
	const doFetch = deps.fetch ?? fetch;
	const sleep =
		deps.sleep ??
		((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
	for (let attempt = 1; ; attempt += 1) {
		const content = body();
		const form = content instanceof FormData;
		// biome-ignore lint/performance/noAwaitInLoops: each attempt waits for the one before it
		const res = await answerOf(() =>
			doFetch(url, {
				body: form ? content : JSON.stringify(content),
				headers: form ? {} : { "Content-Type": "application/json" },
				method: "PATCH",
				signal: AbortSignal.timeout(10_000),
			})
		);
		if (res?.ok) {
			await res.body?.cancel();
			return;
		}
		const last = attempt >= ATTEMPTS;
		if (!res) {
			if (last) {
				throw new DiscordError("discord was not reached");
			}
			await sleep(NOT_YET_MS);
			continue;
		}
		if (res.status === 429 && !last) {
			await sleep(await retryAfterMs(res));
			continue;
		}
		await res.body?.cancel();
		if ((res.status === 404 || res.status >= 500) && !last) {
			await sleep(NOT_YET_MS);
			continue;
		}
		throw new DiscordError(`discord answered ${res.status}`);
	}
}

/** Waits until all of `work` is settled, at most `ms`. */
async function settledWithin(ms: number, work: Promise<void>[]) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<void>((resolve) => {
		timer = setTimeout(resolve, ms);
	});
	await Promise.race([Promise.allSettled(work), timeout]);
	clearTimeout(timer);
}

/** Replies still on their way, so a stopping bot can finish them. */
export function pendingJobs() {
	/** Each job, and what answers its member when the bot stops before it. */
	const jobs = new Map<Promise<void>, () => Promise<void>>();
	return {
		add(work: Promise<void>, lastWord: () => Promise<void>) {
			const job = work.finally(() => jobs.delete(job));
			jobs.set(job, lastWord);
		},
		/**
		 * Waits `settleMs` for what is still on its way. A reply that is not out
		 * by then gets its last word: nothing else would end its "thinking".
		 */
		async drain(settleMs = SETTLE_MS) {
			if (jobs.size === 0) {
				return;
			}
			await settledWithin(settleMs, [...jobs.keys()]);
			const left = [...jobs];
			await settledWithin(LAST_WORD_MS, [
				...left.map(([job]) => job),
				...left.map(([, lastWord]) => lastWord()),
			]);
		},
		get size() {
			return jobs.size;
		},
	};
}
