import { AsyncLocalStorage } from "node:async_hooks";
import type { ClientSession } from "mongoose";
import mongoose from "mongoose";

export interface TxOptions {
	/**
	 * How long the commit is retried (with backoff) while its outcome is
	 * unknown (`UnknownTransactionCommitResult`: lost majority ack, network
	 * error, election). Default `DEFAULT_COMMIT_BUDGET_MS` (12 s).
	 */
	commitBudgetMs?: number;
	/** Retries on `TransientTransactionError` (whole callback re-run). Default 5. */
	maxRetries?: number;
	/** Reuse this session. If it is already inside a transaction, `fn` runs directly (nested call). */
	session?: ClientSession | null;
}

/**
 * Long enough to ride out a replica-set election (~10 s) before giving up on
 * a commit whose outcome is unknown.
 */
export const DEFAULT_COMMIT_BUDGET_MS = 12_000;
let defaultCommitBudgetMs = DEFAULT_COMMIT_BUDGET_MS;

/**
 * Change the default commit retry budget (tests and fault-injection runs
 * that cannot wait 12 s per unknown commit). Returns a restore function.
 */
export function setDefaultCommitBudget(ms: number): () => void {
	const previous = defaultCommitBudgetMs;
	defaultCommitBudgetMs = ms;
	return () => {
		defaultCommitBudgetMs = previous;
	};
}

/**
 * The commit of a transaction may or may not have been applied: every commit
 * attempt within the budget ended with `UnknownTransactionCommitResult`
 * (e.g. the majority acknowledgement was lost). The caller must not report
 * "nothing happened" — the HTTP layer answers `503 OUTCOME_UNKNOWN` and keeps
 * the request's idempotency record.
 */
export class CommitOutcomeUnknownError extends Error {
	readonly code = "OUTCOME_UNKNOWN";
	constructor(cause: unknown) {
		super(
			`Transaction commit outcome unknown: ${cause instanceof Error ? cause.message : String(cause)}`,
			{ cause }
		);
		this.name = "CommitOutcomeUnknownError";
	}
}

export const isCommitOutcomeUnknown = (
	error: unknown
): error is CommitOutcomeUnknownError =>
	error instanceof CommitOutcomeUnknownError;

/**
 * Hook run inside every top-level transaction opened in its async context,
 * just before the commit (`beforeCommit` writes with the transaction's
 * session, so its writes commit or abort with the business writes), and
 * after an acknowledged commit. Used by the HTTP idempotency layer to mark
 * its record "committed" atomically with the mutation.
 */
export interface CommitHook {
	afterCommit?: () => void;
	beforeCommit: (session: ClientSession) => Promise<void>;
	/** The commit's outcome stayed unknown (`CommitOutcomeUnknownError` follows). */
	onOutcomeUnknown?: () => void;
}

const commitHooks = new AsyncLocalStorage<CommitHook>();

/** Run `fn` with `hook` attached to every transaction it opens. */
export const runWithCommitHook = <T>(hook: CommitHook, fn: () => T): T =>
	commitHooks.run(hook, fn);

interface AmbientStore {
	session?: ClientSession | null;
}

/**
 * The session of the Mongoose transaction the caller runs in, if any.
 *
 * With `mongoose.set("transactionAsyncLocalStorage", true)` (set by this
 * package), every Mongoose model call made inside
 * `mongoose.connection.transaction(fn)` joins that transaction automatically.
 * This exposes the same store so `withTransaction` (and therefore every
 * `wallet.*` call) runs inline in it instead of opening a second, independent
 * transaction. Reads Mongoose's internal ALS store (`{ session }`); pinned by
 * a unit test against the installed Mongoose version.
 *
 * Caveat: passing an explicit `{ session: undefined }` to a Mongoose call opts
 * that call out of the ambient transaction (Mongoose only fills the session
 * when the option is absent).
 */
export function ambientSession(): ClientSession | null {
	const als = (
		mongoose as unknown as {
			transactionAsyncLocalStorage?: {
				getStore: () => AmbientStore | undefined;
			};
		}
	).transactionAsyncLocalStorage;
	const session = als?.getStore()?.session ?? null;
	return session?.inTransaction() ? session : null;
}

function hasErrorLabel(error: unknown, label: string): boolean {
	if (typeof error !== "object" || error === null) {
		return false;
	}
	const candidate = error as {
		hasErrorLabel?: (l: string) => boolean;
		errorLabels?: string[];
		errorLabelSet?: Set<string>;
	};
	if (typeof candidate.hasErrorLabel === "function") {
		return candidate.hasErrorLabel(label);
	}
	return (
		candidate.errorLabels?.includes(label) === true ||
		candidate.errorLabelSet?.has(label) === true
	);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Commit; while the outcome is unknown, retry with exponential backoff
 * (50 ms doubling, capped at 2 s, plus jitter) until `budgetMs` is spent,
 * then throw `CommitOutcomeUnknownError`.
 */
async function commitWithRetry(
	session: ClientSession,
	budgetMs: number
): Promise<void> {
	const deadline = Date.now() + budgetMs;
	for (let attempt = 0; ; attempt += 1) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: sequential retry by design
			await session.commitTransaction();
			return;
		} catch (error) {
			if (!hasErrorLabel(error, "UnknownTransactionCommitResult")) {
				throw error;
			}
			const wait = Math.min(50 * 2 ** attempt, 2000) + Math.random() * 25;
			if (Date.now() + wait > deadline) {
				// biome-ignore lint/style/useErrorCause: the constructor sets `cause`
				throw new CommitOutcomeUnknownError(error);
			}
			await sleep(wait);
		}
	}
}

/**
 * Run `fn` inside a MongoDB transaction (requires a replica set).
 * Retries the whole callback on `TransientTransactionError` and the commit on
 * `UnknownTransactionCommitResult` (time-bounded backoff, then
 * `CommitOutcomeUnknownError`). `fn` must be idempotent w.r.t. side effects
 * outside the database (it may run more than once) and must pass `{ session }`
 * to every query.
 *
 * Nested calls (passing a session that is already in a transaction) run `fn`
 * inline so helpers like `wallet.debit` compose inside bigger transactions.
 * Without an explicit session, a call made inside an ambient Mongoose
 * transaction (`ambientSession()`, e.g. a game event) also runs inline.
 */
export async function withTransaction<T>(
	fn: (session: ClientSession) => Promise<T>,
	options: TxOptions = {}
): Promise<T> {
	if (options.session?.inTransaction()) {
		return fn(options.session);
	}
	if (!options.session) {
		const ambient = ambientSession();
		if (ambient) {
			return fn(ambient);
		}
	}
	const maxRetries = options.maxRetries ?? 5;
	const commitBudgetMs = options.commitBudgetMs ?? defaultCommitBudgetMs;
	const hook = commitHooks.getStore();
	const ownsSession = !options.session;
	const session = options.session ?? (await mongoose.startSession());
	try {
		for (let attempt = 0; ; attempt += 1) {
			session.startTransaction({
				readConcern: { level: "snapshot" },
				readPreference: "primary",
				writeConcern: { w: "majority" },
			});
			try {
				// biome-ignore lint/performance/noAwaitInLoops: sequential retry by design
				const result = await fn(session);
				await hook?.beforeCommit(session);
				await commitWithRetry(session, commitBudgetMs).catch((error) => {
					if (isCommitOutcomeUnknown(error)) {
						hook?.onOutcomeUnknown?.();
					}
					throw error;
				});
				hook?.afterCommit?.();
				return result;
			} catch (error) {
				if (session.inTransaction()) {
					await session.abortTransaction().catch(() => undefined);
				}
				if (
					attempt < maxRetries &&
					hasErrorLabel(error, "TransientTransactionError")
				) {
					await sleep(Math.min(25 * 2 ** attempt, 500) + Math.random() * 25);
					continue;
				}
				throw error;
			}
		}
	} finally {
		if (ownsSession) {
			await session.endSession();
		}
	}
}
