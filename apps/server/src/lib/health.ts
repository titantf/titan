/**
 * Liveness / readiness for load balancers and orchestrators.
 *
 *   GET /livez   200 while the process serves requests (no I/O).
 *   GET /readyz  200 once startup finished (critical indexes verified, the
 *                game rev watcher started) and MongoDB answers `hello` within
 *                1 s as a writable replica-set primary; 503 while booting,
 *                draining (SIGTERM received), when the database is down, or
 *                when it is not a replica-set primary (game events, the
 *                ledger and every exactly-once write run in transactions; the
 *                game rev watcher needs change streams).
 *   GET /healthz the same verdict (200 / 503) as JSON with each check, plus
 *                the game rev watcher (`running` / `unavailable` /
 *                `disabled`). An unavailable watcher only degrades (it never
 *                takes an instance out of rotation) — but alert on it: while
 *                it is down, website changes (purchases, bans, Titan+,
 *                inventory) reach game servers only through the plugin's
 *                10 min snapshot revalidation or a reconnect, because the
 *                `players:revs` poll reads GamePlayerRev, which only the
 *                watcher and game events bump. The watcher reopens itself
 *                with backoff (services/game/core/revs.ts); `restarts`
 *                counts that. `revWatcher` reports its backlog (`pending`
 *                changes, `lagMs` of the oldest one); a backlog older than
 *                REV_LAG_DEGRADED_MS also degrades, and so does any job
 *                whose last success is older than 3× its schedule
 *                (`jobs.overdue`, jobs/index.ts `overdueJobs`). `live`
 *                reports the hint feed of `GET /api/live` (`live` / `down` /
 *                `starting`, its reopens and the open streams; null where
 *                LIVE_STREAM is off). A feed that is down degrades: open
 *                streams were ended and every client polls until it is back
 *                (it reopens itself with backoff, services/live/feed.ts).
 *
 * All three are registered before the request logger, so probes do not
 * produce a wide event each.
 */
import { mongoose } from "@hype/db";
import type { Hono } from "hono";

const PING_TIMEOUT_MS = 1000;

export type GameRevWatcherState =
	| "disabled"
	| "starting"
	| "running"
	| "unavailable";

/** Backlog of the game rev watcher (services/game/core/revs.ts `RevWatcher.lag`). */
export interface GameRevWatcherLag {
	lagMs: number;
	lastRev: string | null;
	pending: number;
	/** Reopens after the change stream failed (since process start). */
	restarts?: number;
}

/**
 * State of the live hint feed (services/live/feed.ts): `starting` until its
 * change stream is open, `live` while it delivers, `down` while it reopens
 * after a failure, `stopped` once it was closed (or never started).
 */
export type LiveFeedState = "down" | "live" | "starting" | "stopped";

/** The live layer of this process (services/live/runtime.ts `liveSnapshot`). */
export interface LiveLayerSnapshot {
	/** Reopens of the hint feed after a failure (since process start). */
	restarts: number;
	state: LiveFeedState;
	/** Open live streams. */
	streams: number;
}

/** A rev watcher backlog older than this degrades `/healthz`. */
export const REV_LAG_DEGRADED_MS = 30_000;

/** How long `/healthz` reuses the overdue-jobs answer (one JobRun read). */
const JOBS_CHECK_TTL_MS = 30_000;

const state: {
	draining: boolean;
	jobsCheck: () => Promise<string[]>;
	jobsCache: { at: number; overdue: string[] } | null;
	live: () => LiveLayerSnapshot | null;
	gameRevWatcher: () => GameRevWatcherState;
	gameRevWatcherLag: () => GameRevWatcherLag | null;
	ready: boolean;
} = {
	draining: false,
	jobsCache: null,
	jobsCheck: () => Promise.resolve([]),
	live: () => null,
	gameRevWatcher: () => "disabled",
	gameRevWatcherLag: () => null,
	ready: false,
};

/** Startup finished (index.ts, after `assertCriticalIndexes`). */
export const markReady = () => {
	state.ready = true;
};

/** Shutdown started: report not-ready so the load balancer stops routing here. */
export const markDraining = () => {
	state.draining = true;
};

/** index.ts: how to read the game rev watcher's state (`/healthz`). */
export const reportGameRevWatcher = (
	read: () => GameRevWatcherState,
	lag: () => GameRevWatcherLag | null = () => null
) => {
	state.gameRevWatcher = read;
	state.gameRevWatcherLag = lag;
};

/** index.ts: how to read the live layer (`/healthz`, `/metrics`); null where it is off. */
export const reportLive = (read: () => LiveLayerSnapshot | null) => {
	state.live = read;
};

/** The live layer right now, or null where it is off. */
export const liveLayerSnapshot = (): LiveLayerSnapshot | null => state.live();

/**
 * index.ts: how to list overdue jobs (`/healthz` → `jobs.overdue`; any entry
 * degrades). Read on every replica: a scheduler that stopped is visible
 * wherever the probe lands.
 */
export const reportJobs = (check: () => Promise<string[]>) => {
	state.jobsCheck = check;
	state.jobsCache = null;
};

async function overdueJobs(): Promise<string[] | null> {
	const now = Date.now();
	if (state.jobsCache && now - state.jobsCache.at < JOBS_CHECK_TTL_MS) {
		return state.jobsCache.overdue;
	}
	try {
		const overdue = await state.jobsCheck();
		state.jobsCache = { at: now, overdue };
		return overdue;
	} catch {
		return null;
	}
}

/** Current game rev watcher state + backlog (`/metrics`). */
export const gameRevWatcherSnapshot = () => ({
	lag: state.gameRevWatcherLag(),
	state: state.gameRevWatcher(),
});

/** Test helper: reset to the booting state. */
export const resetHealth = () => {
	state.jobsCheck = () => Promise.resolve([]);
	state.jobsCache = null;
	state.draining = false;
	state.live = () => null;
	state.gameRevWatcher = () => "disabled";
	state.gameRevWatcherLag = () => null;
	state.ready = false;
};

type DatabaseCheck = "ok" | "down" | "not-primary";

interface HelloReply {
	isWritablePrimary?: boolean;
	setName?: string;
}

async function checkDatabase(): Promise<DatabaseCheck> {
	const { connection } = mongoose;
	if (connection.readyState !== 1 || !connection.db) {
		return "down";
	}
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<null>((resolve) => {
		timer = setTimeout(() => resolve(null), PING_TIMEOUT_MS);
	});
	try {
		const hello = await Promise.race([
			connection.db
				.admin()
				.command({ hello: 1 })
				.then((reply) => reply as HelloReply)
				.catch(() => null),
			timeout,
		]);
		if (!hello) {
			return "down";
		}
		return hello.isWritablePrimary && hello.setName ? "ok" : "not-primary";
	} finally {
		clearTimeout(timer);
	}
}

export interface Readiness {
	checks?: { database: DatabaseCheck; gameRevWatcher: GameRevWatcherState };
	ready: boolean;
	reason?: "booting" | "draining" | "database" | "replica-set";
}

export async function readiness(): Promise<Readiness> {
	if (state.draining) {
		return { ready: false, reason: "draining" };
	}
	if (!state.ready) {
		return { ready: false, reason: "booting" };
	}
	const checks = {
		database: await checkDatabase(),
		gameRevWatcher: state.gameRevWatcher(),
	};
	if (checks.database === "down") {
		return { checks, ready: false, reason: "database" };
	}
	if (checks.database === "not-primary") {
		return { checks, ready: false, reason: "replica-set" };
	}
	return { checks, ready: true };
}

const noStore = { "cache-control": "no-store" };

/** Register `/livez`, `/readyz` and `/healthz` (call before any logging middleware). */
// biome-ignore lint/suspicious/noExplicitAny: any Hono env
export function healthRoutes(app: Hono<any, any, any>) {
	app.get("/livez", (c) => c.text("ok", 200, noStore));
	app.get("/readyz", async (c) => {
		const result = await readiness();
		return result.ready
			? c.text("ready", 200, noStore)
			: c.text(`not ready: ${result.reason}`, 503, noStore);
	});
	app.get("/healthz", async (c) => {
		const result = await readiness();
		const revWatcher = state.gameRevWatcherLag();
		const live = state.live();
		const overdue = result.ready ? await overdueJobs() : null;
		let status: "ok" | "degraded" | "unavailable" = "unavailable";
		if (result.ready) {
			status =
				result.checks?.gameRevWatcher === "unavailable" ||
				(revWatcher?.lagMs ?? 0) > REV_LAG_DEGRADED_MS ||
				live?.state === "down" ||
				(overdue?.length ?? 0) > 0
					? "degraded"
					: "ok";
		}
		return c.json(
			{
				checks: result.checks ?? null,
				jobs: overdue === null ? null : { overdue },
				live,
				reason: result.reason ?? null,
				revWatcher,
				status,
			},
			result.ready ? 200 : 503,
			noStore
		);
	});
}
