import { serve } from "bun";

// /healthz (readiness: logged on, web session, recent successful poll, not
// paused) and /livez (process up). Bodies are `{ ok }` only unless
// HEALTH_VERBOSE=true: bot state (login, uptime, poll failures) helps
// outsiders time attacks around outages. Never secrets either way.

export interface HealthStatus {
	/** Intake paused (inventory hard cap reached: sweep keys to cold storage). */
	inventoryPaused: boolean;
	lastPollSuccessAt: number | null;
	loggedOn: boolean;
	pollFailures: number;
	shuttingDown: boolean;
	startedAt: number;
	webSessionAt: number | null;
}

export function evaluateHealth(
	status: HealthStatus,
	pollIntervalMs: number,
	now = Date.now(),
	verbose = false
): { body: Record<string, unknown>; ok: boolean } {
	const pollFresh =
		status.lastPollSuccessAt !== null &&
		now - status.lastPollSuccessAt < pollIntervalMs * 4;
	// Grace period after boot (login + first poll).
	const booting = now - status.startedAt < pollIntervalMs * 3;
	const ok =
		!(status.shuttingDown || status.inventoryPaused) &&
		status.loggedOn &&
		status.webSessionAt !== null &&
		(pollFresh || booting);
	if (!verbose) {
		return { body: { ok }, ok };
	}
	return {
		body: {
			inventoryPaused: status.inventoryPaused,
			lastPollSuccessAt: status.lastPollSuccessAt
				? new Date(status.lastPollSuccessAt).toISOString()
				: null,
			loggedOn: status.loggedOn,
			ok,
			pollFailures: status.pollFailures,
			shuttingDown: status.shuttingDown,
			uptimeSec: Math.round((now - status.startedAt) / 1000),
			webSession: status.webSessionAt !== null,
		},
		ok,
	};
}

export function startHealthServer(options: {
	host: string;
	pollIntervalMs: number;
	port: number;
	status: () => HealthStatus;
	verbose: boolean;
}) {
	return serve({
		fetch(req) {
			const { pathname } = new URL(req.url);
			if (pathname === "/livez") {
				return Response.json({ ok: true });
			}
			if (pathname === "/healthz") {
				const { body, ok } = evaluateHealth(
					options.status(),
					options.pollIntervalMs,
					Date.now(),
					options.verbose
				);
				return Response.json(body, { status: ok ? 200 : 503 });
			}
			return new Response("Not found", { status: 404 });
		},
		hostname: options.host,
		port: options.port,
	});
}
