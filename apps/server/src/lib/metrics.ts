/**
 * Prometheus metrics (text exposition format 0.0.4), no dependency.
 *
 *   GET /metrics   internal only: registered on the API port, which only the
 *                  web tier reaches (the web app rewrites `/api/*` only, so
 *                  `/metrics` is never public). With METRICS_TOKEN set it also
 *                  requires `Authorization: Bearer <token>`.
 *
 * Series (docs/ops/monitoring.md has the alert rules):
 *   hype_http_requests_total{method,route,status}          counter
 *   hype_http_request_duration_seconds{method,route}        histogram
 *   hype_job_runs_total{job,status}                         counter (this process)
 *   hype_job_last_success_timestamp_seconds{job}            gauge (JobRun, all replicas)
 *   hype_job_overdue{job}                                   gauge 0/1
 *   hype_job_queue_pending{job} / _retrying{job}            gauge (delayed job rows)
 *   hype_job_queue_runs_total{job,outcome}                  counter (scheduler process)
 *   hype_job_stream_up / hype_job_stream_restarts_total     scheduler job change stream
 *   hype_webhook_failures_total{target}                     counter
 *   hype_tradebot_stuck_orders                              gauge (last tradebot job run)
 *   hype_game_events_total{status}                          counter (events:batch results)
 *   hype_game_rev_watcher_up / _pending / _lag_seconds / _restarts_total
 *   hype_live_feed_up / hype_live_feed_restarts_total       hint feed of GET /api/live (this process)
 *   hype_live_streams                                       gauge, open live streams (this process)
 *   hype_process_memory_bytes{kind}                         gauge, rss / peak (highest rss) / heap / external /
 *                                                           committed (outside the JS heap) (this process)
 *   hype_cache_entries                                      gauge, answers kept in memory (this process)
 * Process-local counters reset on restart; use rate()/increase().
 */
import { createHash, timingSafeEqual } from "node:crypto";

/** Constant-time string compare (hashes first, so lengths do not leak). */
const sameSecret = (a: string, b: string) =>
	timingSafeEqual(
		createHash("sha256").update(a).digest(),
		createHash("sha256").update(b).digest()
	);

type Labels = Record<string, string>;

const HELP: Record<string, [type: string, help: string]> = {
	hype_cache_entries: ["gauge", "Answers kept in the memory of this process"],
	hype_game_events_total: ["counter", "Game events by batch result status"],
	hype_game_rev_watcher_lag_seconds: [
		"gauge",
		"Age of the oldest unapplied change",
	],
	hype_game_rev_watcher_pending: ["gauge", "Changes received, not applied"],
	hype_game_rev_watcher_restarts_total: [
		"counter",
		"Change stream reopens after a failure",
	],
	hype_game_rev_watcher_up: [
		"gauge",
		"1 while the change stream runs (absent when disabled)",
	],
	hype_http_request_duration_seconds: [
		"histogram",
		"API request duration by route pattern",
	],
	hype_http_requests_total: ["counter", "API requests by route pattern"],
	hype_job_last_success_timestamp_seconds: [
		"gauge",
		"End of the last successful run (any replica)",
	],
	hype_job_overdue: ["gauge", "1 when the last success is > 3 intervals old"],
	hype_job_queue_pending: ["gauge", "Delayed job rows waiting (due or not)"],
	hype_job_queue_retrying: [
		"gauge",
		"Delayed job rows waiting for a retry after a failed run",
	],
	hype_job_queue_runs_total: [
		"counter",
		"Delayed job rows settled by this process, by outcome",
	],
	hype_job_runs_total: ["counter", "Job runs finished by this process"],
	hype_job_stream_restarts_total: [
		"counter",
		"Job change stream reopens after a failure",
	],
	hype_job_stream_up: [
		"gauge",
		"1 while the scheduler's job change stream runs",
	],
	hype_live_feed_restarts_total: [
		"counter",
		"Live hint feed reopens after a failure",
	],
	hype_live_feed_up: [
		"gauge",
		"1 while the live hint feed runs (absent where LIVE_STREAM is off)",
	],
	hype_live_streams: ["gauge", "Open live streams of this process"],
	hype_process_memory_bytes: [
		"gauge",
		"Memory of this process: rss, peak (highest rss), heap (used), external and committed (outside the JS heap)",
	],
	hype_tradebot_payouts_line_stuck: [
		"gauge",
		"1 while approved withdrawals wait and the trade bot took none for an hour (last tradebot-expire-orders run)",
	],
	hype_tradebot_payouts_review: [
		"gauge",
		"Withdrawals the trade bot could not finish (last tradebot-expire-orders run)",
	],
	hype_tradebot_payouts_steam_wait: [
		"gauge",
		"Withdrawals held up by 30+ minutes without an answer from Steam (last tradebot-expire-orders run)",
	],
	hype_tradebot_stuck_orders: [
		"gauge",
		"Key payment orders stuck in accepted (last tradebot-expire-orders run)",
	],
	hype_webhook_failures_total: [
		"counter",
		"Outgoing webhook posts that failed",
	],
};

const METHODS = new Set([
	"DELETE",
	"GET",
	"HEAD",
	"OPTIONS",
	"PATCH",
	"POST",
	"PUT",
]);

/** The method label: arbitrary request methods would grow the series without bound. */
export const methodLabel = (method: string): string =>
	METHODS.has(method) ? method : "OTHER";

/** Request duration buckets (seconds). */
export const DURATION_BUCKETS = [
	0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10,
];

const counters = new Map<string, Map<string, number>>();
const gauges = new Map<string, Map<string, number>>();
const histograms = new Map<
	string,
	Map<string, { buckets: number[]; count: number; sum: number }>
>();

const escapeLabel = (v: string) =>
	v.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/"/g, '\\"');

function key(labels: Labels): string {
	return Object.keys(labels)
		.sort()
		.map((k) => `${k}="${escapeLabel(labels[k] ?? "")}"`)
		.join(",");
}

export function incCounter(name: string, labels: Labels = {}, by = 1): void {
	const series = counters.get(name) ?? new Map<string, number>();
	const k = key(labels);
	series.set(k, (series.get(k) ?? 0) + by);
	counters.set(name, series);
}

export function setGauge(name: string, value: number, labels: Labels = {}) {
	const series = gauges.get(name) ?? new Map<string, number>();
	series.set(key(labels), value);
	gauges.set(name, series);
}

export function observe(name: string, value: number, labels: Labels = {}) {
	const series = histograms.get(name) ?? new Map();
	const k = key(labels);
	const h = series.get(k) ?? {
		buckets: DURATION_BUCKETS.map(() => 0),
		count: 0,
		sum: 0,
	};
	DURATION_BUCKETS.forEach((le, i) => {
		if (value <= le) {
			h.buckets[i] = (h.buckets[i] ?? 0) + 1;
		}
	});
	h.count += 1;
	h.sum += value;
	series.set(k, h);
	histograms.set(name, series);
}

/** Test helper. */
export function resetMetrics(): void {
	counters.clear();
	gauges.clear();
	histograms.clear();
}

const braces = (k: string, extra = "") => {
	const inner = [k, extra].filter(Boolean).join(",");
	return inner ? `{${inner}}` : "";
};

const fmt = (n: number) => (Number.isFinite(n) ? String(n) : "NaN");

/** Render every series; `collectors` refresh scrape-time gauges first. */
export async function renderMetrics(
	collectors: (() => Promise<void> | void)[] = []
): Promise<string> {
	for (const collect of collectors) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: a few collectors, in order
			await collect();
		} catch {
			// A failing collector must not break the scrape.
		}
	}
	const lines: string[] = [];
	const header = (name: string) => {
		const [type, help] = HELP[name] ?? ["untyped", name];
		lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`);
	};
	for (const [name, series] of [...counters, ...gauges].sort(([a], [b]) =>
		a.localeCompare(b)
	)) {
		header(name);
		for (const [k, v] of series) {
			lines.push(`${name}${braces(k)} ${fmt(v)}`);
		}
	}
	for (const [name, series] of histograms) {
		header(name);
		for (const [k, h] of series) {
			DURATION_BUCKETS.forEach((le, i) => {
				lines.push(
					`${name}_bucket${braces(k, `le="${le}"`)} ${h.buckets[i] ?? 0}`
				);
			});
			lines.push(`${name}_bucket${braces(k, 'le="+Inf"')} ${h.count}`);
			lines.push(`${name}_sum${braces(k)} ${fmt(h.sum)}`);
			lines.push(`${name}_count${braces(k)} ${h.count}`);
		}
	}
	return `${lines.join("\n")}\n`;
}

/** Bearer check for /metrics (constant time); open when no token is configured. */
export function metricsAuthorized(
	header: string | undefined,
	token: string | undefined
): boolean {
	if (!token) {
		return true;
	}
	const given = header?.startsWith("Bearer ") ? header.slice(7) : "";
	return given.length > 0 && sameSecret(given, token);
}
