// biome-ignore-all lint/style/noExcessiveClassesPerFile: the game API's single error adapter defines both of its DomainError subclasses
// Single error adapter of the game API (ARCHITECTURE.md §5.3 step 4):
// every error thrown while applying an event becomes exactly one outcome,
// `rejected <code>` (permanent, stored) or `retry <code>` (transient, not
// stored). Domains throw `GameRejection` / `GameRetry` (or `ctx.reject` /
// `ctx.retry`); errors of the composed website services are mapped by shape.
// Both extend `DomainError`, so a service shared by an HTTP route (e.g. MOTD
// minting) can throw them and the global `onError` renders the HTTP status.
import type { ErrorStatus } from "@hype/contracts/errors";
import { DomainError } from "@hype/contracts/errors";
import { InsufficientFunds, WalletError } from "@hype/db/lib/wallet";
import { z } from "zod";

/**
 * Permanent business/validation failure → `rejected <code>` (stored). The
 * `status` (default 422) only matters when it reaches an HTTP route.
 */
export class GameRejection extends DomainError {
	constructor(code: string, message?: string, status: ErrorStatus = 422) {
		super(status, code, message);
		this.name = "GameRejection";
	}
}

/** Transient failure → `retry <code>` (not stored; the plugin backs off). */
export class GameRetry extends DomainError {
	readonly retryAfterMs?: number;
	constructor(code: string, retryAfterMs?: number, message?: string) {
		super(503, code, message);
		this.name = "GameRetry";
		this.retryAfterMs = retryAfterMs;
	}
}

export type Outcome =
	| { kind: "rejected"; code: string; message?: string }
	| {
			kind: "retry";
			code: string;
			retryAfterMs?: number;
			/** Unexpected error: counted toward the type's `maxAttempts`. */
			unexpected: boolean;
			message?: string;
	  };

const CODE_RE = /^[A-Z][A-Z0-9_]{1,63}$/u;

/** A property of an unknown thrown value (undefined for non-objects). */
function prop(value: unknown, key: string): unknown {
	return typeof value === "object" && value !== null
		? (value as Record<string, unknown>)[key]
		: undefined;
}

function hasLabel(error: unknown, label: string): boolean {
	const has = prop(error, "hasErrorLabel");
	if (typeof has === "function") {
		return (has as (l: string) => boolean).call(error, label) === true;
	}
	const labels = prop(error, "errorLabels");
	const set = prop(error, "errorLabelSet");
	return (
		(Array.isArray(labels) && labels.includes(label)) ||
		(set instanceof Set && set.has(label))
	);
}

/** Mongo duplicate key (E11000). */
export { isDuplicateKeyError as isDuplicateKey } from "@hype/db/lib/errors";

const TRANSIENT_CODES = new Set([
	112, // WriteConflict
	251, // NoSuchTransaction
	244, // TransactionCoordinatorSteppingDown
	262, // ExceededTimeLimit
	6, // HostUnreachable
	7, // HostNotFound
	89, // NetworkTimeout
	91, // ShutdownInProgress
	189, // PrimarySteppedDown
	10_107, // NotWritablePrimary
	11_600, // InterruptedAtShutdown
	11_602, // InterruptedDueToReplStateChange
	13_436, // NotPrimaryOrSecondary
]);

function isTransient(error: unknown): boolean {
	if (
		hasLabel(error, "TransientTransactionError") ||
		hasLabel(error, "UnknownTransactionCommitResult") ||
		hasLabel(error, "RetryableWriteError")
	) {
		return true;
	}
	const code = prop(error, "code");
	if (typeof code === "number" && TRANSIENT_CODES.has(code)) {
		return true;
	}
	const name = prop(error, "name");
	return (
		name === "MongoNetworkError" ||
		name === "MongoServerSelectionError" ||
		name === "MongoNetworkTimeoutError"
	);
}

/** Map any thrown value to the event outcome. */
export function toOutcome(error: unknown): Outcome {
	if (error instanceof GameRejection) {
		return { code: error.code, kind: "rejected", message: error.message };
	}
	if (error instanceof GameRetry) {
		return {
			code: error.code,
			kind: "retry",
			message: error.message,
			retryAfterMs: error.retryAfterMs,
			unexpected: false,
		};
	}
	if (error instanceof InsufficientFunds) {
		return {
			code: "INSUFFICIENT_FUNDS",
			kind: "rejected",
			message: error.message,
		};
	}
	if (error instanceof WalletError) {
		return { code: error.code, kind: "rejected", message: error.message };
	}
	if (error instanceof z.ZodError) {
		return {
			code: "INVALID_PAYLOAD",
			kind: "rejected",
			message: error.issues[0]?.message ?? "Invalid payload",
		};
	}
	// The event transaction's CSOT timeout (tx.ts): out of batch budget.
	if (prop(error, "name") === "MongoOperationTimeoutError") {
		return {
			code: "BATCH_TIME_BUDGET",
			kind: "retry",
			message: "Not processed in this request; send it again",
			retryAfterMs: 0,
			unexpected: false,
		};
	}
	if (isTransient(error)) {
		return {
			code: "WRITE_CONFLICT",
			kind: "retry",
			message: error instanceof Error ? error.message : String(error),
			unexpected: false,
		};
	}
	// HttpError and every service error class (InventoryError, CommerceError,
	// ChallengeError, CasinoError, ChatError, MarketError, AdminError, …):
	// numeric 4xx `status` + string `code`.
	const status = prop(error, "status");
	const code = prop(error, "code");
	const message = prop(error, "message");
	if (
		typeof status === "number" &&
		status >= 400 &&
		status <= 499 &&
		typeof code === "string" &&
		CODE_RE.test(code)
	) {
		return {
			code,
			kind: "rejected",
			message: typeof message === "string" ? message : undefined,
		};
	}
	return {
		code: "INTERNAL",
		kind: "retry",
		message: error instanceof Error ? error.message : String(error),
		unexpected: true,
	};
}
