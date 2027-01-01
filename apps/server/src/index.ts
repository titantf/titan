import { mongoose } from "@hype/db";
import { serve } from "bun";

import { createApp, flushLogDrain, MAX_REQUEST_BODY_BYTES } from "./app";
import { ENV } from "./env.server";
import { overdueJobs, startScheduler, stopJobs } from "./jobs";
import { listenHost } from "./lib/deploy-config";
import { postsDone } from "./lib/discord-work";
import { lastAnswer } from "./lib/drain";
import { disposeAppRuntime, startAppRuntime } from "./lib/effect/runtime";
import {
	markReady,
	reportGameRevWatcher,
	reportJobs,
	reportLive,
} from "./lib/health";
import { assertCriticalIndexes } from "./lib/indexes";
import { startMemoryWatch } from "./lib/memory-watch";
import { createShutdown } from "./lib/shutdown";
import { warmReads } from "./lib/warm-reads";
import { WARM_LOADS, warmStart } from "./lib/warm-start";
import { closeChatStreams } from "./routes/chat/stream";
import { startAchievementSync } from "./services/achievements/sync-soon";
import { startEmailPipeline } from "./services/email";
import { logGameError } from "./services/game/core/log";
import {
	type RevWatcher,
	startRevWatcher,
} from "./services/game/core/rev-watcher";
import { liveSnapshot, startLive, stopLive } from "./services/live/runtime";
import { startMedalSync } from "./services/medals/sync-soon";

/**
 * Keep idle keep-alive sockets open longer than any proxy in front of us
 * (Next's `/api` rewrite, load balancers: typically 5–60 s). Bun's default
 * of 10 s closed sockets the proxy was about to reuse → ECONNRESET / 500.
 * Bun's maximum is 255 s.
 */
export const IDLE_TIMEOUT_SECONDS = 120;

// `bun --hot` re-evaluates this module (serve reloads in place): process-wide
// state (signal handlers, the game rev watcher) lives here.
const registry = globalThis as {
	__hypeRevWatcher?: RevWatcher | null;
	__hypeShutdownRegistered?: boolean;
};

const app = createApp();

// The Effect application runtime (lib/effect/runtime.ts): its layer is built
// once here, so a broken layer fails the boot instead of the first request.
// Under `bun --hot` the runtime module disposes the previous runtime itself.
await startAppRuntime();

// Exactly-once guards rely on unique indexes; never run jobs without them.
await assertCriticalIndexes();

// Player email: queueEmail writes to the outbox from here on (a logged
// no-op before; it answers "disabled" when useSend is not configured).
startEmailPipeline();

// Medals arrive as they are earned (#226) and a new achievement coin tells its
// player (#343); before the jobs, whose change stream has the routes of both.
if (ENV.NODE_ENV !== "test") {
	startMedalSync();
	startAchievementSync();
}

// Before the jobs, which would compete with these reads.
if (ENV.NODE_ENV !== "test") {
	await warmStart({ ...WARM_LOADS, pages: () => warmReads(app) });
}

if (ENV.JOBS_ENABLED !== false && ENV.NODE_ENV !== "test") {
	startScheduler();
}

/** Close the game rev watcher (shutdown, hot reload). */
const stopRevWatcher = async () => {
	const watcher = registry.__hypeRevWatcher;
	registry.__hypeRevWatcher = null;
	await watcher
		?.close()
		.catch((err: unknown) =>
			logGameError("[game-revs] watcher failed to close", err)
		);
};

// Game API: website changes → section revs within ~1 s (docs/game/ARCHITECTURE.md §7.2).
// Started before we report ready, so a fresh instance only takes traffic once
// it propagates website changes to game servers (or knows it cannot: change
// streams unavailable → `/healthz` reports it and the watcher keeps retrying
// with backoff; meanwhile only the plugin's 10 min revalidation catches up).
if (ENV.GAME_REV_WATCHER !== false && ENV.NODE_ENV !== "test") {
	await stopRevWatcher();
	reportGameRevWatcher(() => "starting");
	const watcher = await startRevWatcher().catch((err: unknown) => {
		logGameError("[game-revs] watcher failed to start", err);
		return null;
	});
	registry.__hypeRevWatcher = watcher;
	reportGameRevWatcher(
		() => watcher?.state() ?? "unavailable",
		() => watcher?.lag() ?? null
	);
}

// Live updates (`GET /api/live`): the hint feed is started before we report
// ready, so the first stream of a fresh instance is served, not refused.
// Without change streams the feed stays down and keeps retrying with
// backoff; the route answers 503 meanwhile and every client polls.
if (ENV.LIVE_STREAM !== false && ENV.NODE_ENV !== "test") {
	await stopLive();
	await startLive();
	reportLive(liveSnapshot);
}

const server = serve({
	fetch: async (request, bunServer) =>
		lastAnswer(await app.fetch(request, bunServer)),
	hostname: listenHost(ENV),
	idleTimeout: IDLE_TIMEOUT_SECONDS,
	// Backstop for the per-route `bodyLimit` middleware (Bun's default is 128 MB).
	maxRequestBodySize: MAX_REQUEST_BODY_BYTES,
	port: ENV.PORT ?? 3000,
});

// Every replica reports overdue jobs: a stopped scheduler shows wherever
// the probe lands (/healthz → jobs.overdue).
reportJobs(() => overdueJobs());
markReady();
if (ENV.NODE_ENV !== "test") {
	startMemoryWatch();
}

// Register the signal handlers once per process.
if (!registry.__hypeShutdownRegistered) {
	registry.__hypeShutdownRegistered = true;
	const shutdown = createShutdown({
		// Buffered log events (OTLP drain) go out before the process exits.
		disconnect: async () => {
			await flushLogDrain().catch(() => undefined);
			await mongoose.disconnect();
		},
		// The current runtime (a hot reload may have replaced the first one).
		disposeRuntime: disposeAppRuntime,
		exit: (code) => process.exit(code),
		finishPosts: postsDone,
		server,
		// Background work that is not a job: the game rev watcher's change
		// stream, the live layer and the chat streams. Ending the streams here lets
		// `server.stop` finish: a stream is a request that never ends by itself.
		stopBackground: async () => {
			closeChatStreams();
			await Promise.all([stopRevWatcher(), stopLive()]);
		},
		// Every scheduled job, the game API's (`jobs/pkg-game.ts`) included.
		stopJobs,
	});
	for (const signal of ["SIGTERM", "SIGINT"] as const) {
		process.on(signal, () => {
			shutdown(signal).catch(() => process.exit(1));
		});
	}
}
