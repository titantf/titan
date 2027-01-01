// GET /metrics and the per-request HTTP metrics (lib/metrics.ts).
import { memoryUsage } from "bun:jsc";
import type { Context, Hono, MiddlewareHandler } from "hono";
import { matchedRoutes } from "hono/route";

import { ENV } from "../env.server";
import { jobStatuses } from "../jobs";
import { cacheSize } from "../services/stats/cache";
import { gameRevWatcherSnapshot, liveLayerSnapshot } from "./health";
import { trackWork } from "./memory-watch";
import {
	incCounter,
	methodLabel,
	metricsAuthorized,
	observe,
	renderMetrics,
	setGauge,
} from "./metrics";

/** The route pattern that answered (`/api/forum/threads/:id`), never the raw path. */
export function endpointRoute(c: Context): string {
	const endpoint = matchedRoutes(c)
		.filter((r) => r.method !== "ALL")
		.at(-1);
	return endpoint?.path ?? "unmatched";
}

/** Count and time every /api request by route pattern. */
export const httpMetrics: MiddlewareHandler = async (c, next) => {
	const started = performance.now();
	const method = methodLabel(c.req.method);
	const done = trackWork("request", () => `${method} ${endpointRoute(c)}`);
	try {
		await next();
	} finally {
		done();
		const route = endpointRoute(c);
		incCounter("hype_http_requests_total", {
			method,
			route,
			status: String(c.res.status),
		});
		observe(
			"hype_http_request_duration_seconds",
			(performance.now() - started) / 1000,
			{ method, route }
		);
	}
};

async function collectJobs() {
	for (const job of await jobStatuses()) {
		const last = job.run?.lastSuccessAt;
		if (last) {
			setGauge(
				"hype_job_last_success_timestamp_seconds",
				Math.floor(Date.parse(last) / 1000),
				{ job: job.name }
			);
		}
		setGauge("hype_job_overdue", job.overdue ? 1 : 0, { job: job.name });
		setGauge("hype_job_queue_pending", job.queue?.pending ?? 0, {
			job: job.name,
		});
		setGauge("hype_job_queue_retrying", job.queue?.retrying ?? 0, {
			job: job.name,
		});
		setGauge("hype_job_queue_dead", job.dead, { job: job.name });
	}
}

function collectRevWatcher() {
	const { lag, state } = gameRevWatcherSnapshot();
	if (state === "disabled") {
		return;
	}
	setGauge("hype_game_rev_watcher_up", state === "running" ? 1 : 0);
	if (lag) {
		setGauge("hype_game_rev_watcher_pending", lag.pending);
		setGauge("hype_game_rev_watcher_lag_seconds", lag.lagMs / 1000);
		setGauge("hype_game_rev_watcher_restarts_total", lag.restarts ?? 0);
	}
}

function collectLive() {
	const live = liveLayerSnapshot();
	if (!live) {
		return;
	}
	setGauge("hype_live_feed_up", live.state === "live" ? 1 : 0);
	setGauge("hype_live_feed_restarts_total", live.restarts);
	setGauge("hype_live_streams", live.streams);
}

function collectMemory() {
	const { external, heapUsed, rss } = process.memoryUsage();
	// Counters the process already keeps: heapStats() would walk the whole heap.
	const { currentCommit, peak } = memoryUsage();
	for (const [kind, bytes] of Object.entries({
		committed: currentCommit,
		external,
		heap: heapUsed,
		peak,
		rss,
	})) {
		setGauge("hype_process_memory_bytes", bytes, { kind });
	}
	setGauge("hype_cache_entries", cacheSize());
}

/** Register GET /metrics (before the request logger: no wide event per scrape). */
// biome-ignore lint/suspicious/noExplicitAny: any Hono env
export function metricsRoute(app: Hono<any, any, any>) {
	app.get("/metrics", async (c) => {
		if (!metricsAuthorized(c.req.header("authorization"), ENV.METRICS_TOKEN)) {
			return c.text("unauthorized", 401, { "cache-control": "no-store" });
		}
		const body = await renderMetrics([
			collectJobs,
			collectRevWatcher,
			collectLive,
			collectMemory,
		]);
		return c.body(body, 200, {
			"cache-control": "no-store",
			"content-type": "text/plain; version=0.0.4; charset=utf-8",
		});
	});
}
