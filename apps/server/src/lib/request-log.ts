/**
 * Log from service code that may run inside a request or outside one (jobs,
 * fire-and-forget work). Inside a request the fields go on the request's wide
 * event, so they keep its `requestId`; outside one a standalone event is
 * emitted. Prefer `c.get("log")` in route code.
 */
import type { WalletChange } from "@hype/db/lib/wallet";
import type { RequestLogger } from "evlog";
import { log as globalLog } from "evlog";
// Aliased: this is evlog's request-scope accessor, not a React hook.
import { useLogger as requestScopeLogger } from "evlog/hono";

export type LogLevel = "info" | "warn" | "error";

const finished = new WeakSet<RequestLogger>();

/** Called by `requestEvents` once the request's event is out. */
export function markRequestLogFinished(log: RequestLogger | undefined): void {
	if (log) {
		finished.add(log);
	}
}

function requestLogger(): RequestLogger | null {
	try {
		return requestScopeLogger();
	} catch {
		return null;
	}
}

/** The current request's logger while its event is open, else null. */
export function currentRequestLog(): RequestLogger | null {
	const log = requestLogger();
	return log && !finished.has(log) ? log : null;
}

/**
 * Record `fields` (with an `action`) at `level`. A request event keeps its own
 * level for `info`; `warn`/`error` raise it.
 */
export function logEvent(
	level: LogLevel,
	fields: Record<string, unknown> & { action: string },
	error?: unknown
): void {
	const reqLog = currentRequestLog();
	if (!reqLog) {
		// Outside a request, or after its event was emitted (fire-and-forget
		// work): a standalone event, still carrying the request's id.
		const parentId = requestLogger()?.getContext().requestId;
		const payload: Record<string, unknown> = { ...fields };
		if (error !== undefined) {
			payload.error = errorFields(error);
		}
		if (typeof parentId === "string") {
			payload.requestId = parentId;
		}
		globalLog[level](payload);
		return;
	}
	if (level === "error") {
		reqLog.error(
			error instanceof Error
				? error
				: new Error(String(error ?? fields.action)),
			fields
		);
	} else if (level === "warn") {
		reqLog.warn(
			fields.action,
			error === undefined ? fields : { ...fields, cause: errorFields(error) }
		);
	} else {
		reqLog.set(fields);
	}
}

function errorFields(error: unknown) {
	return error instanceof Error
		? { message: error.message, name: error.name, stack: error.stack }
		: { message: String(error) };
}

/** Max wallet changes listed on one wide event (game batches can apply many). */
export const ECONOMY_EVENT_LIMIT = 20;

const economySeen = new WeakMap<RequestLogger, Set<string>>();

/**
 * Wallet observer (`setWalletObserver`): each balance change made while
 * handling a request goes on its wide event as `economy[]` (`action` = the
 * ledger reason). A retried transaction reports the same change again; those
 * repeats are dropped.
 */
export function recordEconomy(changes: WalletChange[]): void {
	const log = currentRequestLog();
	if (!log) {
		return;
	}
	let seen = economySeen.get(log);
	if (!seen) {
		seen = new Set();
		economySeen.set(log, seen);
	}
	const fresh: Record<string, unknown>[] = [];
	let dropped = 0;
	for (const change of changes) {
		const key = `${change.userId}|${change.currency}|${change.delta}|${change.reason}|${change.refType ?? ""}|${change.refId ?? ""}`;
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		if (seen.size > ECONOMY_EVENT_LIMIT) {
			dropped += 1;
			continue;
		}
		fresh.push({
			action: change.reason,
			amount: change.delta,
			balanceAfter: change.balanceAfter,
			currency: change.currency,
			refId: change.refId,
			refType: change.refType,
			target: { userId: change.userId },
		});
	}
	if (fresh.length > 0) {
		log.set({ economy: fresh });
	}
	if (dropped > 0) {
		log.set({ economyTruncated: true });
	}
}
