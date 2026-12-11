import type { DrainContext } from "evlog";
import { createFsDrain } from "evlog/fs";
import { createEvlog } from "evlog/next";
import { createInstrumentation } from "evlog/next/instrumentation/create";
import { sendBatchToOTLP } from "evlog/otlp";
import { createDrainPipeline } from "evlog/pipeline";

import { ENV } from "@/env";
import { readRuntimeEnv } from "@/lib/runtime-env";

/**
 * OTLP/HTTP log drain when OTEL_EXPORTER_OTLP_ENDPOINT is set on the running
 * container (read at startup through runtime-env: the build's value would be
 * frozen in); development writes .evlog/logs; otherwise stdout only.
 * docs/ops/monitoring.md.
 */
function webDrain(): ((ctx: DrainContext) => void) | undefined {
	const endpoint = readRuntimeEnv("OTEL_EXPORTER_OTLP_ENDPOINT");
	if (endpoint) {
		const headers: Record<string, string> = {};
		for (const part of readRuntimeEnv("OTEL_EXPORTER_OTLP_HEADERS").split(
			","
		)) {
			const i = part.indexOf("=");
			if (i > 0) {
				headers[part.slice(0, i).trim()] = decodeURIComponent(
					part.slice(i + 1).trim()
				);
			}
		}
		return createDrainPipeline<DrainContext>({
			batch: { intervalMs: 5000, size: 50 },
			maxBufferSize: 5000,
		})((batch) =>
			sendBatchToOTLP(
				batch.map((c) => c.event),
				{ endpoint, headers }
			)
		);
	}
	return ENV.NODE_ENV === "production" ? undefined : createFsDrain();
}

export const { withEvlog, useLogger, log, createError } = createEvlog({
	drain: webDrain(),
	service: "hype-web",
});

export const { register, onRequestError } = createInstrumentation({
	service: "hype-web",
});
