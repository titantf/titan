/**
 * `idempotent()` — exactly-once semantics for mutation routes.
 *
 * Clients send `Idempotency-Key: <uuid>` (the web api-client and the native
 * fetch helper do this automatically for every POST/PUT/PATCH/DELETE).
 * The first request with a key inserts a `pending` IdempotencyRecord (unique
 * on subject + scope + key — the insert *is* the lock), runs the handler and
 * stores the response. Then, for 24h:
 * - same key + same payload, finished → the stored response is replayed
 *   (same status and body, header `Idempotent-Replayed: true`);
 * - same key + same payload, still running → 409 `IN_PROGRESS`;
 * - same key + different payload (method, path, query or body) → 409
 *   `IDEMPOTENCY_KEY_REUSED`.
 * Failures that are safe to retry (thrown errors, 5xx, 408/409/423/425/429,
 * and staff who still have to pass two-step sign-in) release the key so the client can retry with the same key. A success whose
 * body is too large to store is replayed as 409 `IDEMPOTENT_REPLAY_UNAVAILABLE`
 * (the mutation is never run twice). A refusal is replayed as that refusal.
 *
 * Exactly-once across crashes and lost acknowledgements: every transaction
 * the handler opens with `withTransaction` also marks the record `committed`
 * (same session, see `runWithCommitHook`), so the record and the mutation
 * commit or abort together. Hence:
 * - a commit whose outcome stays unknown → 503 `OUTCOME_UNKNOWN` +
 *   Retry-After, the record is kept: the retry either sees `committed` (→ 409
 *   `IDEMPOTENT_REPLAY_UNAVAILABLE`, never a second run) or, when nothing was
 *   committed, takes the key over at once and runs the handler;
 * - storing the response failing (or the process dying) after the commit
 *   leaves a `committed` record: never a 500 for a committed mutation, never
 *   a second run;
 * - a retry that takes over an expired lease writes a new owner token, which
 *   fences the old worker: its commit aborts (409 `IN_PROGRESS`).
 *
 * @example
 * routes.post(
 *   "/admin/gems",
 *   requireRole("root"),
 *   idempotent(),
 *   validate("json", schema),
 *   async (c) => c.json(await grantGems(...))
 * );
 */
import { createHash, randomUUID } from "node:crypto";

import { errorBody } from "@hype/contracts/errors";
import {
	IDEMPOTENCY_HEADER,
	IDEMPOTENT_REPLAY_HEADER,
	isIdempotencyKey,
	isMutation,
} from "@hype/contracts/idempotency";
import { IDEMPOTENCY_TTL_MS, IdempotencyRecordModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { type CommitHook, runWithCommitHook } from "@hype/db/lib/tx";
import type { Context, MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { HttpError } from "./errors";
import type { AppEnv } from "./http";
import { hashBody } from "./idempotency-body";
import { tagRoute } from "./route-meta";

export interface IdempotentOptions {
	/**
	 * Where the key is when the client cannot send the header: a game plugin
	 * puts it in the path (#1967) or in the body (#1954). Replaces the header.
	 */
	key?: (
		c: Context<AppEnv>
	) => Promise<string | undefined> | string | undefined;
	/**
	 * How long a pending record blocks retries before a retry may take it over.
	 * Default 30 s. A takeover fences the previous worker's transactions.
	 */
	leaseMs?: number;
	/**
	 * Bodies larger than this are not stored: a retry with the key gets 409
	 * `IDEMPOTENT_REPLAY_UNAVAILABLE` (never a second run). Default 512 KiB.
	 * 0 keeps a secret in the answer out of the database. A lower number than
	 * the default counts for successes only: a refusal is stored as it is, or
	 * the retry would hear that the refused request succeeded.
	 */
	maxStoredBytes?: number;
	/** Reject mutations without a key (400 `IDEMPOTENCY_KEY_REQUIRED`). Default true. */
	required?: boolean;
	/** Override the scope (default `METHOD /matched/route/pattern`). */
	scope?: string;
	/** Override the subject (default `u:<userId>` or `anon`). */
	subject?: (c: Context<AppEnv>) => string;
}

export const DEFAULT_LEASE_MS = 30 * 1000;
const DEFAULT_MAX_STORED = 512 * 1024;
/** Statuses that mean "try again", so the key is released instead of stored. */
const RETRYABLE = new Set([408, 409, 423, 425, 429]);
/** Identifies this process in lease tokens (diagnostics). */
const BOOT_ID = randomUUID().slice(0, 8);
/** Attempts (with backoff) to store a finished response. */
const SETTLE_ATTEMPTS = 4;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function hashRequest(c: Context<AppEnv>): Promise<string> {
	const url = new URL(c.req.url);
	const params = [...url.searchParams.entries()].sort(([a], [b]) =>
		a < b ? -1 : 1
	);
	const hash = createHash("sha256")
		.update(c.req.method)
		.update("\n")
		.update(url.pathname)
		.update("\n")
		.update(new URLSearchParams(params).toString())
		.update("\n");
	if (c.req.raw.bodyUsed) {
		// A middleware before this one (a bot's signature check) read it
		// already: Hono keeps that copy for the validators too.
		hashBody(hash, c.req, await c.req.arrayBuffer());
	} else if (c.req.raw.body) {
		// Clone so validators downstream can still read the body.
		hashBody(hash, c.req, await c.req.raw.clone().arrayBuffer());
	}
	return hash.digest("hex");
}

const conflictError = (code: string, message: string) =>
	new HttpError(409, code, message);

const REPLAY_UNAVAILABLE_MESSAGE =
	"The original request already succeeded, but its response cannot be replayed. Reload to see the result.";

const replayUnavailableBody = (details: Record<string, unknown>) =>
	JSON.stringify(
		errorBody(
			"IDEMPOTENT_REPLAY_UNAVAILABLE",
			REPLAY_UNAVAILABLE_MESSAGE,
			details
		)
	);

function replay(record: {
	body?: string | null;
	contentType?: string | null;
	status?: number | null;
}): Response {
	const headers = new Headers({
		[IDEMPOTENT_REPLAY_HEADER]: "true",
		"Cache-Control": "private, no-store",
	});
	if (record.contentType) {
		headers.set("Content-Type", record.contentType);
	}
	const status = record.status ?? 200;
	const body = status === 204 || status === 205 ? null : (record.body ?? "");
	return new Response(body, { headers, status });
}

function subjectOf(c: Context<AppEnv>, options: IdempotentOptions): string {
	if (options.subject) {
		return options.subject(c);
	}
	const user = c.get("user");
	return user ? `u:${user.id}` : "anon";
}

/** Read and validate the key; `null` = proceed without idempotency. */
async function readKey(
	c: Context<AppEnv>,
	options: IdempotentOptions
): Promise<string | null> {
	const key = options.key
		? await options.key(c)
		: c.req.header(IDEMPOTENCY_HEADER);
	if (!key) {
		if (options.required === false) {
			return null;
		}
		throw new HttpError(
			400,
			"IDEMPOTENCY_KEY_REQUIRED",
			`This action needs an ${IDEMPOTENCY_HEADER} header`
		);
	}
	if (!isIdempotencyKey(key)) {
		throw new HttpError(
			400,
			"IDEMPOTENCY_KEY_INVALID",
			`This page sent a malformed request ID (${IDEMPOTENCY_HEADER} must be a UUID). Reload the page and try again.`
		);
	}
	return key;
}

interface Claim {
	key: string;
	leaseMs: number;
	requestHash: string;
	scope: string;
	subject: string;
}

interface Claimed {
	id: unknown;
	owner: string;
}

const inProgress = (c: Context<AppEnv>, message: string) => {
	c.header("Retry-After", "1");
	return conflictError("IN_PROGRESS", message);
};

/** The worker lost its lease to a retry: its transaction must not commit. */
class LeaseLost extends HttpError {
	readonly retryAfterSeconds = 1;
	constructor() {
		super(
			409,
			"IN_PROGRESS",
			"This request is being processed by a newer attempt"
		);
	}
}

/**
 * Insert-first lock. Returns the record id + lease token to run the handler
 * under, or a `Response` to send instead (replay of a finished request).
 */
async function claim(
	c: Context<AppEnv>,
	{ key, leaseMs, requestHash, scope, subject }: Claim
): Promise<Claimed | Response> {
	const now = new Date();
	const owner = `${BOOT_ID}:${randomUUID()}`;
	try {
		const created = await IdempotencyRecordModel.create({
			expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
			key,
			lockedUntil: new Date(now.getTime() + leaseMs),
			owner,
			requestHash,
			scope,
			state: "pending",
			subject,
		});
		return { id: created._id, owner };
	} catch (err) {
		if (!isDuplicateKeyError(err)) {
			throw err;
		}
	}
	const existing = await IdempotencyRecordModel.findOne({
		key,
		scope,
		subject,
	}).lean();
	if (!existing) {
		// Released between our insert and read: ask the client to retry.
		throw inProgress(c, "Request is being processed");
	}
	if (existing.requestHash !== requestHash) {
		throw conflictError(
			"IDEMPOTENCY_KEY_REUSED",
			"This Idempotency-Key was already used for a different request"
		);
	}
	if (existing.state === "done") {
		return replay(existing);
	}
	if (existing.state === "committed") {
		// The mutation committed but its response was never stored (lost
		// acknowledgement, settle failure, crash). Never run it again.
		if (existing.lockedUntil > now) {
			throw inProgress(c, "The original request is still being processed");
		}
		return replay({
			body: replayUnavailableBody({ state: "committed" }),
			contentType: "application/json",
			status: 409,
		});
	}
	// Pending: take it over only when the first worker's lease expired. The
	// new owner token fences the first worker (see `commitHook`).
	const takeover = await IdempotencyRecordModel.findOneAndUpdate(
		{ _id: existing._id, lockedUntil: { $lte: now }, state: "pending" },
		{ $set: { lockedUntil: new Date(now.getTime() + leaseMs), owner } },
		{ returnDocument: "after" }
	).lean();
	if (!takeover) {
		throw inProgress(c, "The original request is still being processed");
	}
	return { id: takeover._id, owner };
}

interface RequestHook extends CommitHook {
	/** The handler returned: later transactions (background work) are not ours. */
	closed: boolean;
	/** A transaction of this request committed (acknowledged). */
	committed: boolean;
	/** A commit of this request ended with an unknown outcome. */
	outcomeUnknown: boolean;
}

/**
 * Marks the record `committed` inside each transaction the handler commits,
 * fenced on the lease token: when a retry took the key over, the update
 * matches nothing and the transaction aborts instead of acting twice.
 */
function commitHook({ id, owner }: Claimed): RequestHook {
	const hook: RequestHook = {
		afterCommit: () => {
			if (!hook.closed) {
				hook.committed = true;
			}
		},
		beforeCommit: async (session) => {
			if (hook.closed) {
				return;
			}
			const res = await IdempotencyRecordModel.updateOne(
				{ _id: id, owner, state: { $in: ["pending", "committed"] } },
				{ $set: { committedAt: new Date(), state: "committed" } },
				{ session }
			);
			if (res.matchedCount === 0) {
				throw new LeaseLost();
			}
		},
		closed: false,
		committed: false,
		onOutcomeUnknown: () => {
			if (!hook.closed) {
				hook.outcomeUnknown = true;
			}
		},
		outcomeUnknown: false,
	};
	return hook;
}

/** Retry a record write with backoff; false when it kept failing. */
async function persist(
	c: Context<AppEnv>,
	what: string,
	write: () => Promise<unknown>
): Promise<boolean> {
	for (let attempt = 1; ; attempt += 1) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: sequential retry by design
			await write();
			return true;
		} catch (error) {
			if (attempt >= SETTLE_ATTEMPTS) {
				c.get("log")?.error?.(
					error instanceof Error ? error : new Error(String(error)),
					{ idempotency: { step: what } }
				);
				return false;
			}
			await sleep(100 * 2 ** attempt);
		}
	}
}

/**
 * Store the handler's response, or release the key when it is retryable and
 * nothing was committed (never with `keepAnswer` set). Never throws: the response the handler produced is
 * what the client gets.
 */
async function settle(
	c: Context<AppEnv>,
	claimed: Claimed,
	hook: RequestHook,
	scope: string,
	options: IdempotentOptions
): Promise<void> {
	const { id, owner } = claimed;
	const mine = { _id: id, owner };
	const { res } = c;
	if (hook.outcomeUnknown) {
		// Keep the record: if the commit landed it says `committed` (the retry
		// gets IDEMPOTENT_REPLAY_UNAVAILABLE); if not, it is still pending and
		// the retry may take it over at once.
		await persist(c, "unknown-outcome", () =>
			IdempotencyRecordModel.updateOne(mine, {
				$set: { lockedUntil: new Date() },
			})
		);
		return;
	}
	if (
		!c.get("keepAnswer") &&
		(c.error ||
			c.get("twoStepRefused") ||
			res.status >= 500 ||
			RETRYABLE.has(res.status))
	) {
		if (hook.committed) {
			// Something committed before the failure: the key must never run
			// the handler again. A retry learns it already happened.
			c.get("log")?.warn?.(
				`idempotency: ${scope} failed after a committed transaction; key kept`
			);
			await persist(c, "keep-committed", () =>
				IdempotencyRecordModel.updateOne(mine, {
					$set: { lockedUntil: new Date() },
				})
			);
			return;
		}
		await persist(c, "release", () =>
			IdempotencyRecordModel.deleteOne({ ...mine, state: "pending" })
		);
		return;
	}
	const body = res.body ? await res.clone().text() : "";
	const maxStored = options.maxStoredBytes ?? DEFAULT_MAX_STORED;
	const limit =
		res.status < 400 ? maxStored : Math.max(maxStored, DEFAULT_MAX_STORED);
	if (Buffer.byteLength(body) > limit) {
		// The mutation succeeded: never release the key (a retry would run it
		// again). Store a small marker instead, so a retry learns it is done.
		c.get("log")?.warn?.(
			`idempotency: response for ${scope} too large to store`
		);
		await persist(c, "store-marker", () =>
			IdempotencyRecordModel.updateOne(mine, {
				$set: {
					body: replayUnavailableBody({ status: res.status }),
					completedAt: new Date(),
					contentType: "application/json",
					state: "done",
					status: 409,
				},
			})
		);
		return;
	}
	await persist(c, "store", () =>
		IdempotencyRecordModel.updateOne(mine, {
			$set: {
				body,
				completedAt: new Date(),
				contentType: res.headers.get("content-type") ?? undefined,
				state: "done",
				status: res.status,
			},
		})
	);
}

/**
 * Opt a mutation route into idempotency (see module docs). Place it after
 * `requireUser`/`requireRole`/`rateLimit` and before `successLimit` and
 * `validate`.
 */
export const idempotent = (
	options: IdempotentOptions = {}
): MiddlewareHandler<AppEnv> =>
	tagRoute(
		createMiddleware<AppEnv>(async (c, next) => {
			if (!isMutation(c.req.method)) {
				return next();
			}
			const key = await readKey(c, options);
			if (!key) {
				return next();
			}
			const scope = options.scope ?? `${c.req.method} ${c.req.routePath}`;
			const claimed = await claim(c, {
				key,
				leaseMs: options.leaseMs ?? DEFAULT_LEASE_MS,
				requestHash: await hashRequest(c),
				scope,
				subject: subjectOf(c, options),
			});
			if (claimed instanceof Response) {
				return claimed;
			}
			const hook = commitHook(claimed);
			try {
				await runWithCommitHook(hook, next);
			} catch (err) {
				hook.closed = true;
				if (!(hook.committed || hook.outcomeUnknown)) {
					await IdempotencyRecordModel.deleteOne({
						_id: claimed.id,
						owner: claimed.owner,
						state: "pending",
					}).catch(() => undefined);
				}
				throw err;
			}
			hook.closed = true;
			await settle(c, claimed, hook, scope, options);
		}),
		{
			kind: "idempotent",
			// What the API reference says about the header.
			required: options.required !== false && !options.key,
		}
	);
