// POST /events:batch (alias /events/batch) — ARCHITECTURE.md §5.
import {
	BatchRequestShellSchema,
	BatchResponseSchema,
	EventEnvelopeSchema,
	LIMITS,
} from "@hype/game-contract";
import { type Context, Hono } from "hono";

// Batch-level refusals (INVALID_BATCH 400, RATE_LIMITED 429 + Retry-After,
// INSTALL_BOUND/BOOT_SUPERSEDED/INSTALL_LIMIT 409) are DomainErrors thrown by
// the service and rendered by the global `onError`.
import { HttpError } from "../../lib/http";
import { incCounter } from "../../lib/metrics";
import { describe } from "../../lib/route-meta";
import { processBatch, tallyResults } from "../../services/game/core/batch";
import {
	createBatchTimes,
	watchStalls,
} from "../../services/game/core/batch-times";
import { followReportedBuild } from "../../services/servers/stable-build";
import { type GameEnv, gameServer, perServerLimit, readJsonBody } from "./auth";

async function handleBatch(c: Context<GameEnv>) {
	const body = await readJsonBody(c);
	const events = (body as { events?: unknown } | null)?.events;
	if (Array.isArray(events) && events.length > LIMITS.maxEventsPerBatch) {
		throw new HttpError(
			413,
			"PAYLOAD_TOO_LARGE",
			`At most ${LIMITS.maxEventsPerBatch} events per batch`
		);
	}
	const log = c.get("log");
	const times = createBatchTimes();
	const stalls = watchStalls();
	let stall = 0;
	const res = await processBatch(gameServer(c), body, {
		log: (message, err) =>
			log.error(err instanceof Error ? err : new Error(message), {
				message,
			}),
		// No new event starts once the plugin gave up on this request.
		signal: c.req.raw.signal,
		times,
	}).finally(() => {
		stall = stalls.stop();
	});
	const sender = (
		body as {
			server?: { installId?: unknown; pluginVersion?: unknown };
		} | null
	)?.server;
	const { lane } = (body ?? {}) as { lane?: unknown };
	const installId = sender?.installId;
	if (typeof sender?.pluginVersion === "string") {
		followReportedBuild(sender.pluginVersion);
	}
	log.set({
		game: {
			batch: tallyResults(res.results),
			times: { ...times.view(), stall },
			...(lane === "press" ? { lane } : {}),
			...(typeof installId === "string"
				? { installId: installId.slice(0, 64) }
				: {}),
		},
	});
	for (const result of res.results) {
		incCounter("hype_game_events_total", { status: result.status });
	}
	return c.json(res);
}

const limit = perServerLimit("game.batch", LIMITS.batchRequestsPerMinute);

const batchDoc = describe({
	// The body is read by `readJsonBody` (byte limit before parsing) and each
	// event is validated on its own, so it is documented here.
	request: BatchRequestShellSchema.extend({
		events: EventEnvelopeSchema.array().max(LIMITS.maxEventsPerBatch),
	}),
	response: BatchResponseSchema,
	summary:
		"Apply a batch of game events exactly-once (per-event applied / rejected / duplicate / retry)",
});

export const eventsRoutes = new Hono<GameEnv>()
	.post("/events:batch", batchDoc, limit, (c) => handleBatch(c))
	.post("/events/batch", batchDoc, limit, (c) => handleBatch(c));
