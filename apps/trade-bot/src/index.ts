// Hype trade bot: receives TF2 Mann Co. Supply Crate Keys as payment for
// Titan+ (payments mode) or accepts every donation (donations mode). See
// README.md for setup, secrets and the operational runbook.
import { createAlerter } from "./alert";
import { BackendClient, BackendError } from "./backend";
import { backoffDelay, sleep } from "./backoff";
import { backendSettings, ConfigError, loadConfig } from "./config";
import { DonationProcessor } from "./donations";
import { evaluateHealth, startHealthServer } from "./health";
import { acquireInstanceLock, InstanceLockError } from "./instance-lock";
import { createLifecycle, ExitCode } from "./lifecycle";
import { createLogger } from "./logger";
import { BotMonitor, LeaseHeldError } from "./monitor";
import { OfferProcessor } from "./processor";
import { SteamBot } from "./steam";
import { createTokenStore } from "./token-store";

const HEARTBEAT_INTERVAL_MS = 30_000;
/** A crashed predecessor's lease expires after LEASE_TTL (90 s): wait that long before giving up. */
const LEASE_WAIT_MS = 2 * 60_000;

async function main() {
	let loaded: ReturnType<typeof loadConfig>;
	try {
		loaded = loadConfig();
	} catch (error) {
		// ConfigError lists key names only, never values.
		console.error(
			error instanceof ConfigError ? error.message : "Invalid configuration"
		);
		process.exit(ExitCode.Config);
	}
	const { config, secrets, warnings } = loaded;
	const { logger, scrubber } = createLogger({
		level: config.LOG_LEVEL,
		secrets,
	});
	for (const warning of warnings) {
		logger.warn({ config: true }, warning);
	}
	const alert = createAlerter({ logger, url: config.ALERT_WEBHOOK_URL });
	const life = createLifecycle({
		alert: (event, fields) => alert(event, fields),
		exit: (code) => process.exit(code),
		logger,
	});
	process.on("SIGTERM", () => life.shutdown("SIGTERM"));
	process.on("SIGINT", () => life.shutdown("SIGINT"));
	process.on("unhandledRejection", (reason) => {
		logger.error({ err: reason }, "unhandled rejection");
	});
	process.on("uncaughtException", (err) => {
		life.fatal("uncaught-exception", ExitCode.Software, { err });
	});

	const tokens = createTokenStore(config.DATA_DIR, (m) => logger.warn(m));
	let lock: ReturnType<typeof acquireInstanceLock>;
	try {
		lock = acquireInstanceLock(config.DATA_DIR);
	} catch (error) {
		if (error instanceof InstanceLockError) {
			await life.fatal("instance-lock-held", ExitCode.LeaseHeld, {
				pid: error.pid,
			});
			return;
		}
		throw error;
	}
	// The refresh token is a credential too: scrub it from logs once known.
	scrubber.add(tokens.read());

	const donations = config.TRADEBOT_MODE === "donations";
	let processor: OfferProcessor | DonationProcessor | null = null;
	const timers: ReturnType<typeof setInterval>[] = [];

	const reconcile = () => {
		if (!(processor instanceof OfferProcessor)) {
			return;
		}
		processor.reconcile().catch((err: unknown) => {
			logger.warn({ err }, "reconciliation failed");
		});
	};

	const steam: SteamBot = new SteamBot({
		config,
		handlers: {
			onFatal: (reason, fields) => {
				life.fatal(reason, ExitCode.Fatal, fields);
			},
			onNewOffer: (offer) => {
				processor?.handle(offer);
			},
			onPollOffers: (offers) => {
				processor?.sweep(offers).catch((err: unknown) => {
					logger.warn({ err }, "poll sweep failed");
				});
			},
			onReady: reconcile,
			onSecret: (value) => scrubber.add(value),
			onSecurityEvent: (event) => {
				// The bot never sends offers: someone else controls the account.
				alert("security.sent_offer", { ...event });
				steam
					.cancelSentOffer(event.offerId)
					.catch((err: unknown) =>
						logger.error({ err, ...event }, "could not cancel the sent offer")
					)
					.finally(() =>
						life.fatal("compromise-signal", ExitCode.Fatal, { ...event })
					);
			},
		},
		logger,
		tokens: {
			clear: () => tokens.clear(),
			read: () => tokens.read(),
			write: (t) => {
				scrubber.add(t);
				tokens.write(t);
			},
		},
	});

	const health = startHealthServer({
		host: config.HEALTH_HOST,
		pollIntervalMs: config.POLL_INTERVAL_MS,
		port: config.HEALTH_PORT,
		status: () => steam.status,
		verbose: config.HEALTH_VERBOSE,
	});

	// Shutdown order: stop intake, finish in-flight work, leave Steam, give up the lease.
	life.onStop("timers", () => {
		for (const t of timers) {
			clearInterval(t);
		}
		steam.status.shuttingDown = true;
	});
	life.onStop("processor", () => processor?.stop(20_000));
	life.onStop("steam", () => steam.shutdown());

	if (donations) {
		// No backend: accept every receive-only offer (see donations.ts).
		processor = new DonationProcessor({
			alert: (event, fields) => alert(event, fields),
			logger,
			steam,
		});
		life.onStop("health", () => health.stop());
		life.onStop("lock", () => lock.release());
		steam.start();
		logger.info(
			{
				healthPort: health.port,
				mode: config.TRADEBOT_MODE,
				playingAppId: config.PLAYING_APP_ID,
				pollIntervalMs: config.POLL_INTERVAL_MS,
			},
			"trade bot started"
		);
		return;
	}

	const backend = new BackendClient(backendSettings(config));
	const payments = new OfferProcessor({
		alert: (event, fields) => alert(event, fields),
		backend,
		escrowPolicy: config.ESCROW_POLICY,
		logger,
		steam,
	});
	processor = payments;

	const monitor = new BotMonitor({
		alert: (event, fields) => alert(event, fields),
		backend,
		countKeys: () => steam.countKeys(),
		hardCap: config.INVENTORY_HARD_CAP,
		healthy: () => evaluateHealth(steam.status, config.POLL_INTERVAL_MS).ok,
		logger,
		onLeaseLost: () => {
			life.fatal("lease-lost", ExitCode.LeaseHeld);
		},
		softCap: config.INVENTORY_SOFT_CAP,
		status: steam.status,
	});

	life.onStop("lease", () => monitor.release());
	life.onStop("health", () => health.stop());
	life.onStop("lock", () => lock.release());

	// Single instance across hosts: hold the backend lease before logging into Steam.
	const started = Date.now();
	for (let attempt = 0; ; attempt += 1) {
		if (life.stopping) {
			return;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: retry until the lease is ours
			await monitor.acquire();
			break;
		} catch (error) {
			if (
				error instanceof LeaseHeldError &&
				Date.now() - started > LEASE_WAIT_MS
			) {
				await life.fatal("lease-held", ExitCode.LeaseHeld);
				return;
			}
			logger.warn(
				{
					code: error instanceof BackendError ? error.code : undefined,
					err: error,
				},
				"waiting for the backend lease"
			);
			await sleep(backoffDelay(attempt, { baseMs: 5000, maxMs: 30_000 }));
		}
	}

	steam.start();
	timers.push(
		setInterval(() => {
			reconcile();
			payments.verifyPayments().catch((err: unknown) => {
				logger.warn({ err }, "payment verification failed");
			});
		}, config.RECONCILE_INTERVAL_MS),
		setInterval(() => {
			monitor.tick();
		}, HEARTBEAT_INTERVAL_MS)
	);
	logger.info(
		{
			escrowPolicy: config.ESCROW_POLICY,
			healthPort: health.port,
			instanceId: monitor.instanceId,
			mode: config.TRADEBOT_MODE,
			playingAppId: config.PLAYING_APP_ID,
			pollIntervalMs: config.POLL_INTERVAL_MS,
		},
		"trade bot started"
	);
}

main();
