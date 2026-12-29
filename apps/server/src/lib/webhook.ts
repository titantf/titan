/**
 * Outbound webhooks (Discord relays). Best effort: never throws, but every
 * failure (network error, timeout, non-2xx) is logged once as
 * `action: "webhook.failed"` with the target name and status — never the URL,
 * which carries the webhook secret — and counted per target.
 */
import { trackPost } from "./discord-work";
import { incCounter } from "./metrics";
import { logEvent } from "./request-log";

const failures = new Map<string, number>();

/** Failures per target since the process started (for tests and probes). */
export const webhookFailureCount = (target: string): number =>
	failures.get(target) ?? 0;

export interface PostWebhookOptions {
	fetchImpl?: typeof fetch;
	/** Sent besides the content type (the bot's token). */
	headers?: Record<string, string>;
	timeoutMs?: number;
}

export interface WebhookAnswer {
	ok: boolean;
	/** How long a 429 asks to wait; null when it does not say. */
	retryAfterMs: number | null;
	/** Null: no answer (network error, timeout). */
	status: number | null;
}

function retryAfterOf(res: Response): number | null {
	const seconds =
		res.status === 429 ? Number(res.headers.get("retry-after")) : 0;
	return Number.isFinite(seconds) && seconds > 0
		? Math.ceil(seconds * 1000)
		: null;
}

async function send(
	target: string,
	url: string,
	body: unknown,
	{ fetchImpl = fetch, headers, timeoutMs = 10_000 }: PostWebhookOptions = {}
): Promise<WebhookAnswer> {
	let retryAfterMs: number | null = null;
	let status: number | null = null;
	let error: unknown;
	try {
		const res = await fetchImpl(url, {
			body: JSON.stringify(body),
			headers: { ...headers, "content-type": "application/json" },
			method: "POST",
			signal: AbortSignal.timeout(timeoutMs),
		});
		({ status } = res);
		if (res.ok) {
			return { ok: true, retryAfterMs, status };
		}
		retryAfterMs = retryAfterOf(res);
	} catch (caught) {
		error = caught;
	}
	const count = (failures.get(target) ?? 0) + 1;
	failures.set(target, count);
	incCounter("hype_webhook_failures_total", { target });
	logEvent(
		"warn",
		{
			action: "webhook.failed",
			webhook: { failures: count, status, target },
		},
		error
	);
	return { ok: false, retryAfterMs, status };
}

/** POST `body` as JSON to `url`, and what came back. */
export const sendJsonWebhook = (
	target: string,
	url: string,
	body: unknown,
	options?: PostWebhookOptions
): Promise<WebhookAnswer> => trackPost(send(target, url, body, options));

/** POST `body` as JSON to `url`. Resolves true on a 2xx, false otherwise. */
export async function postJsonWebhook(
	target: string,
	url: string,
	body: unknown,
	options?: PostWebhookOptions
): Promise<boolean> {
	return (await sendJsonWebhook(target, url, body, options)).ok;
}
