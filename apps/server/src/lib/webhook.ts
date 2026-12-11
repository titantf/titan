/**
 * Outbound webhooks (Discord relays). Best effort: never throws, but every
 * failure (network error, timeout, non-2xx) is logged once as
 * `action: "webhook.failed"` with the target name and status — never the URL,
 * which carries the webhook secret — and counted per target.
 */
import { incCounter } from "./metrics";
import { logEvent } from "./request-log";

const failures = new Map<string, number>();

/** Failures per target since the process started (for tests and probes). */
export const webhookFailureCount = (target: string): number =>
	failures.get(target) ?? 0;

export interface PostWebhookOptions {
	fetchImpl?: typeof fetch;
	timeoutMs?: number;
}

/** POST `body` as JSON to `url`. Resolves true on a 2xx, false otherwise. */
export async function postJsonWebhook(
	target: string,
	url: string,
	body: unknown,
	{ fetchImpl = fetch, timeoutMs = 10_000 }: PostWebhookOptions = {}
): Promise<boolean> {
	let status: number | undefined;
	let error: unknown;
	try {
		const res = await fetchImpl(url, {
			body: JSON.stringify(body),
			headers: { "content-type": "application/json" },
			method: "POST",
			signal: AbortSignal.timeout(timeoutMs),
		});
		if (res.ok) {
			return true;
		}
		({ status } = res);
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
			webhook: { failures: count, status: status ?? null, target },
		},
		error
	);
	return false;
}
