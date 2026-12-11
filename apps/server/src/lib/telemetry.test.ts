import { describe, expect, test } from "bun:test";
import { serve } from "bun";
import type { DrainContext } from "evlog";

import {
	incCounter,
	methodLabel,
	metricsAuthorized,
	observe,
	renderMetrics,
	resetMetrics,
	setGauge,
} from "./metrics";
import { parseOtlpHeaders, shouldDrain } from "./telemetry";

const ev = (event: Record<string, unknown>, method?: string): DrainContext =>
	({
		event: { level: "info", ...event },
		request: method ? { method, path: "/api/x" } : undefined,
	}) as DrainContext;

describe("shouldDrain (LOG_DRAIN_SAMPLE_PERCENT)", () => {
	const never = () => 0.99;
	test("samples only successful, fast GET request events", () => {
		expect(
			shouldDrain(ev({ status: 200, durationMs: 12 }, "GET"), 10, never)
		).toBe(false);
		expect(
			shouldDrain(ev({ status: 200, durationMs: 12 }, "GET"), 10, () => 0.05)
		).toBe(true);
		expect(shouldDrain(ev({ status: 200 }, "GET"), 100, never)).toBe(true);
	});

	test("errors, warnings, audit, mutations, 4xx/5xx, slow and non-request events are always kept", () => {
		expect(
			shouldDrain(ev({ level: "error", status: 200 }, "GET"), 0, never)
		).toBe(true);
		expect(
			shouldDrain(ev({ level: "warn", status: 200 }, "GET"), 0, never)
		).toBe(true);
		expect(
			shouldDrain(ev({ audit: { action: "x" }, status: 200 }, "GET"), 0, never)
		).toBe(true);
		expect(shouldDrain(ev({ status: 200 }, "POST"), 0, never)).toBe(true);
		expect(shouldDrain(ev({ status: 404 }, "GET"), 0, never)).toBe(true);
		expect(
			shouldDrain(ev({ durationMs: 1500, status: 200 }, "GET"), 0, never)
		).toBe(true);
		expect(shouldDrain(ev({ action: "job.run" }), 0, never)).toBe(true);
	});

	test("OTLP headers parse the OTel k=v list", () => {
		expect(
			parseOtlpHeaders("Authorization=Bearer%20abc, x-scope=tenant-1")
		).toEqual({
			Authorization: "Bearer abc",
			"x-scope": "tenant-1",
		});
		expect(parseOtlpHeaders(undefined)).toEqual({});
	});
});

describe("Prometheus exposition", () => {
	test("request methods outside the standard set share one label", () => {
		expect(methodLabel("GET")).toBe("GET");
		expect(methodLabel("PATCH")).toBe("PATCH");
		expect(methodLabel("FOO123")).toBe("OTHER");
	});

	test("counters, gauges and histograms render with labels", async () => {
		resetMetrics();
		incCounter("hype_http_requests_total", {
			method: "GET",
			route: "/api/forum/threads/:id",
			status: "200",
		});
		incCounter("hype_http_requests_total", {
			method: "GET",
			route: "/api/forum/threads/:id",
			status: "200",
		});
		setGauge("hype_tradebot_stuck_orders", 3);
		observe("hype_http_request_duration_seconds", 0.03, {
			method: "GET",
			route: "/api/x",
		});
		const text = await renderMetrics([
			() => setGauge("hype_job_overdue", 1, { job: "draw-jackpot" }),
		]);
		expect(text).toContain("# TYPE hype_http_requests_total counter");
		expect(text).toContain(
			'hype_http_requests_total{method="GET",route="/api/forum/threads/:id",status="200"} 2'
		);
		expect(text).toContain("hype_tradebot_stuck_orders 3");
		expect(text).toContain('hype_job_overdue{job="draw-jackpot"} 1');
		expect(text).toContain(
			'hype_http_request_duration_seconds_bucket{method="GET",route="/api/x",le="0.05"} 1'
		);
		expect(text).toContain(
			'hype_http_request_duration_seconds_bucket{method="GET",route="/api/x",le="0.025"} 0'
		);
		expect(text).toContain(
			'hype_http_request_duration_seconds_count{method="GET",route="/api/x"} 1'
		);
		resetMetrics();
	});

	test("bearer check is open without a token and exact with one", () => {
		expect(metricsAuthorized(undefined, undefined)).toBe(true);
		const token = "t".repeat(40);
		expect(metricsAuthorized(`Bearer ${token}`, token)).toBe(true);
		expect(metricsAuthorized("Bearer nope", token)).toBe(false);
		expect(metricsAuthorized(undefined, token)).toBe(false);
	});
});

describe("createLogDrain with OTEL_EXPORTER_OTLP_ENDPOINT", () => {
	test("batches events to the OTLP/HTTP logs endpoint with the configured headers", async () => {
		const received: { auth: string | null; body: unknown; path: string }[] = [];
		const server = serve({
			fetch: async (req) => {
				received.push({
					auth: req.headers.get("authorization"),
					body: await req.json(),
					path: new URL(req.url).pathname,
				});
				return new Response("{}", { status: 200 });
			},
			port: 0,
		});
		try {
			const { createLogDrain } = await import("./telemetry");
			const drain = createLogDrain({
				LOG_DRAIN_SAMPLE_PERCENT: 0,
				OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${server.port}`,
				OTEL_EXPORTER_OTLP_HEADERS: "Authorization=Bearer%20sekret",
			});
			expect(drain).toBeDefined();
			drain?.(
				ev({
					action: "job.run",
					job: "draw-jackpot",
					service: "hype-server",
					timestamp: new Date().toISOString(),
				})
			);
			// Sampled out (0 %): a fast successful GET.
			drain?.(
				ev(
					{
						status: 200,
						durationMs: 3,
						service: "hype-server",
						timestamp: new Date().toISOString(),
					},
					"GET"
				)
			);
			await drain?.flush?.();
			expect(received).toHaveLength(1);
			expect(received[0]?.path).toBe("/v1/logs");
			expect(received[0]?.auth).toBe("Bearer sekret");
			const text = JSON.stringify(received[0]?.body);
			expect(text).toContain("job.run");
			expect(text).not.toContain('"durationMs":3');
		} finally {
			server.stop(true);
		}
	});
});
