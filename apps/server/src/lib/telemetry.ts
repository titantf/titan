/**
 * Where wide events go besides stdout (docs/ops/monitoring.md).
 *
 * - OTEL_EXPORTER_OTLP_ENDPOINT set: every event is batched (50 events or
 *   5 s, bounded buffer, retries) to an OTLP/HTTP logs endpoint — the
 *   OpenTelemetry Collector, Grafana Loki/Alloy, Axiom, HyperDX, … —
 *   with OTEL_EXPORTER_OTLP_HEADERS (`k=v,k2=v2`) for authentication.
 * - otherwise: development writes .evlog/logs (analyze-logs skill); production
 *   and tests only print to stdout (Docker json-file; ship it or set the
 *   endpoint).
 *
 * LOG_DRAIN_SAMPLE_PERCENT samples only what is cheap to lose: successful,
 * fast, GET/HEAD request events (layout fetches, presence pings, polls).
 * Errors and warnings, audit events, mutations (purchases, trades, staff
 * actions), 4xx/5xx, slow requests (≥ 1 s) and every non-request event (jobs,
 * game, ledger, alerts) are always drained. stdout keeps everything.
 */
import type { DrainContext } from "evlog";
import { createFsDrain } from "evlog/fs";
import { sendBatchToOTLP } from "evlog/otlp";
import { createDrainPipeline } from "evlog/pipeline";

export interface TelemetryEnv {
	LOG_DRAIN_SAMPLE_PERCENT?: number;
	NODE_ENV?: string;
	OTEL_EXPORTER_OTLP_ENDPOINT?: string;
	OTEL_EXPORTER_OTLP_HEADERS?: string;
}

/** `k=v,k2=v2` (OTel convention, values URL-encoded) → headers. */
export function parseOtlpHeaders(
	raw: string | undefined
): Record<string, string> {
	const out: Record<string, string> = {};
	for (const part of (raw ?? "").split(",")) {
		const i = part.indexOf("=");
		if (i > 0) {
			const name = part.slice(0, i).trim();
			const value = part.slice(i + 1).trim();
			if (name) {
				out[name] = decodeURIComponent(value);
			}
		}
	}
	return out;
}

/** Slower requests are always kept (ms). */
export const SLOW_REQUEST_MS = 1000;

/** Whether an event goes to the drain (see the header). */
export function shouldDrain(
	ctx: DrainContext,
	samplePercent: number,
	random: () => number = Math.random
): boolean {
	if (samplePercent >= 100) {
		return true;
	}
	const { event } = ctx;
	const method = String(
		ctx.request?.method ?? event.method ?? ""
	).toUpperCase();
	if (!method) {
		return true; // not a request: jobs, game, alerts, ledger, shutdown
	}
	const status = typeof event.status === "number" ? event.status : 0;
	if (
		event.level !== "info" ||
		event.audit !== undefined ||
		(method !== "GET" && method !== "HEAD") ||
		status >= 400 ||
		(event.durationMs ?? 0) >= SLOW_REQUEST_MS
	) {
		return true;
	}
	return random() * 100 < Math.max(0, samplePercent);
}

export type LogDrain = ((ctx: DrainContext) => void) & {
	flush?: () => Promise<void>;
};

/** The process-wide drain for `initLogger` (undefined = stdout only). */
export function createLogDrain(env: TelemetryEnv): LogDrain | undefined {
	const sample = env.LOG_DRAIN_SAMPLE_PERCENT ?? 100;
	if (env.OTEL_EXPORTER_OTLP_ENDPOINT) {
		const config = {
			endpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT,
			headers: parseOtlpHeaders(env.OTEL_EXPORTER_OTLP_HEADERS),
		};
		const pipeline = createDrainPipeline<DrainContext>({
			batch: { intervalMs: 5000, size: 50 },
			maxBufferSize: 5000,
			onDropped: (events, error) => {
				console.error(
					JSON.stringify({
						action: "log.drain.dropped",
						count: events.length,
						error: error?.message,
						level: "error",
					})
				);
			},
		})((batch) =>
			sendBatchToOTLP(
				batch.map((c) => c.event),
				config
			)
		);
		const drain: LogDrain = (ctx) => {
			if (shouldDrain(ctx, sample)) {
				pipeline(ctx);
			}
		};
		drain.flush = () => pipeline.flush();
		return drain;
	}
	if (env.NODE_ENV === "production" || env.NODE_ENV === "test") {
		return;
	}
	const fs = createFsDrain();
	return (ctx) => {
		fs(ctx);
	};
}
