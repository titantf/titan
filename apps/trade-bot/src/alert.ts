// Page-worthy events → structured log line (`alert: true`) and, when
// ALERT_WEBHOOK_URL is set, a JSON POST `{ text }` (Slack/Discord/most
// incident tools accept it). Repeats of the same event about the same offer or
// order are suppressed for `minIntervalMs` so a stuck order cannot flood the
// channel; one the webhook did not take may go again after RETRY_AFTER_MS.
import type { Logger } from "pino";

export interface AlerterOptions {
	fetch?: typeof fetch;
	logger: Logger;
	minIntervalMs?: number;
	now?: () => number;
	timeoutMs?: number;
	url?: string | undefined;
}

export type Alerter = (
	event: string,
	fields?: Record<string, unknown>
) => Promise<void>;

/** A post that failed holds back its repeats this long, not `minIntervalMs`. */
const RETRY_AFTER_MS = 60_000;

/** What an alert is about; two orders with one reason are two alerts. */
const subjectOf = (fields: Record<string, unknown>): string =>
	String(
		fields.tradeOfferId ??
			fields.orderId ??
			fields.offerId ??
			fields.reason ??
			""
	);

const fieldText = (fields: Record<string, unknown>): string =>
	Object.entries(fields)
		.filter(([, v]) => v !== undefined && v !== null && v !== "")
		.map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
		.join(" ");

export function createAlerter(options: AlerterOptions): Alerter {
	const now = options.now ?? Date.now;
	const fetchImpl = options.fetch ?? fetch;
	const minInterval = options.minIntervalMs ?? 15 * 60_000;
	/** When the same alert may be posted again. */
	const quietUntil = new Map<string, number>();
	return async (event, fields = {}) => {
		options.logger.error({ ...fields, alert: true, event }, `ALERT ${event}`);
		const key = `${event}:${subjectOf(fields)}`;
		if (now() < (quietUntil.get(key) ?? Number.NEGATIVE_INFINITY)) {
			return;
		}
		quietUntil.set(key, now() + minInterval);
		if (!options.url) {
			return;
		}
		const notTaken = () =>
			quietUntil.set(key, now() + Math.min(RETRY_AFTER_MS, minInterval));
		try {
			const res = await fetchImpl(options.url, {
				body: JSON.stringify({
					text: `[titan-trade-bot] ${event} ${fieldText(fields)}`.trim(),
				}),
				headers: { "content-type": "application/json" },
				method: "POST",
				redirect: "error",
				signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
			});
			if (!res.ok) {
				notTaken();
				options.logger.warn(
					{ event, status: res.status },
					"alert webhook rejected"
				);
			}
		} catch (error) {
			notTaken();
			options.logger.warn({ err: error, event }, "alert webhook failed");
		}
	};
}
