// Page-worthy events → structured log line (`alert: true`) and, when
// ALERT_WEBHOOK_URL is set, a JSON POST `{ text }` (Slack/Discord/most
// incident tools accept it). Repeats of the same event + offer are
// suppressed for `minIntervalMs` so a stuck order cannot flood the channel.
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

const fieldText = (fields: Record<string, unknown>): string =>
	Object.entries(fields)
		.filter(([, v]) => v !== undefined && v !== null && v !== "")
		.map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
		.join(" ");

export function createAlerter(options: AlerterOptions): Alerter {
	const now = options.now ?? Date.now;
	const fetchImpl = options.fetch ?? fetch;
	const minInterval = options.minIntervalMs ?? 15 * 60_000;
	const lastSent = new Map<string, number>();
	return async (event, fields = {}) => {
		options.logger.error({ ...fields, alert: true, event }, `ALERT ${event}`);
		const key = `${event}:${String(fields.tradeOfferId ?? fields.reason ?? "")}`;
		const last = lastSent.get(key);
		if (last !== undefined && now() - last < minInterval) {
			return;
		}
		lastSent.set(key, now());
		if (!options.url) {
			return;
		}
		try {
			const res = await fetchImpl(options.url, {
				body: JSON.stringify({
					text: `[hype-trade-bot] ${event} ${fieldText(fields)}`.trim(),
				}),
				headers: { "content-type": "application/json" },
				method: "POST",
				redirect: "error",
				signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
			});
			if (!res.ok) {
				options.logger.warn(
					{ event, status: res.status },
					"alert webhook rejected"
				);
			}
		} catch (error) {
			options.logger.warn({ err: error, event }, "alert webhook failed");
		}
	};
}
