// Titan trade bot: takes keys and Refined Metal for the orders of the Gems
// exchange, accepts donations, and (both switched off by default) sends the
// trade offers for orders itself and pays approved gem withdrawals. See README.md for setup, secrets and the operational runbook.
import type { Logger } from "pino";

import { createAlerter } from "./alert";
import { BackendClient, BackendError } from "./backend";
import { backoffDelay, sleep } from "./backoff";
import {
	type BotConfig,
	backendSettings,
	ConfigError,
	idles,
	loadConfig,
} from "./config";
import { evaluateHealth, startHealthServer } from "./health";
import { IdleRecord } from "./idle-record";
import { IdleSeat } from "./idle-seat";
import { acquireInstanceLock, InstanceLockError } from "./instance-lock";
import { createLifecycle, ExitCode } from "./lifecycle";
import { createLogger } from "./logger";
import { BotMonitor, LeaseHeldError } from "./monitor";
import { OrderOfferSender } from "./order-offers";
import { verifyDelivered } from "./payout-verify";
import { PayoutSender } from "./payouts";
import { OfferProcessor } from "./processor";
import { SteamBot } from "./steam";
import { STOCK_INTERVAL_MS, StockReporter } from "./stock";
import { startTicketsChat } from "./tickets-chat";
import { createTokenStore } from "./token-store";

const HEARTBEAT_INTERVAL_MS = 30_000;
const LATE_CREDIT_CHECK_MS = 60_000;
const PAYOUT_INTERVAL_MS = 60_000;
/** A player waits for this one. */
const ORDER_OFFER_INTERVAL_MS = 20_000;
/** A crashed predecessor's lease expires after LEASE_TTL (90 s): wait that long before giving up. */
const LEASE_WAIT_MS = 2 * 60_000;
/** Well below LEASE_TTL: the lease is renewed only after the start. */
const OFFERS_WAIT_MS = 20_000;

/** #1332: idle on the Idle server between jobs (IDLE_SERVER_ID or IDLE_SERVER, set on the host only). */
function idleSeat(
	config: BotConfig,
	orders: OfferProcessor,
	steam: SteamBot,
	logger: Logger
): IdleSeat | null {
	if (!idles(config) || config.PLAYING_APP_ID === 0) {
		return null;
	}
	const seat = new IdleSeat({
		busy: () => orders.busy > 0,
		log: logger,
		playing: steam.playing,
		resumeMs: config.IDLE_RESUME_MS,
		server: config.IDLE_SERVER_NAME,
	});
	steam.onFriendMessage(() => seat.work("chat"));
	return seat;
}

/** #1332: the Idle server's address follows its live record on the site. */
function idleRecord(
	config: BotConfig,
	steam: SteamBot,
	logger: Logger
): IdleRecord | null {
	if (!config.IDLE_SERVER_ID || config.PLAYING_APP_ID === 0) {
		return null;
	}
	return new IdleRecord({
		appId: config.PLAYING_APP_ID,
		backendUrl: config.BACKEND_URL,
		log: logger,
		playing: steam.playing,
		serverId: config.IDLE_SERVER_ID,
	});
}

/** How often a sender looks. Off: it only finishes what is open, as rarely as the rest. */
const lookEvery = (on: boolean, busyMs: number, restMs: number): number =>
	on ? busyMs : restMs;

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

	let processor: OfferProcessor | null = null;
	let payouts: PayoutSender | null = null;
	let orderOffers: OrderOfferSender | null = null;
	let seat: IdleSeat | null = null;
	let record: IdleRecord | null = null;
	const timers: ReturnType<typeof setInterval>[] = [];

	const reconcile = () => {
		processor?.reconcile().catch((err: unknown) => {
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
				seat?.work("offer");
				processor?.handle(offer);
			},
			onPollOffers: (offers) => {
				processor?.sweep(offers).catch((err: unknown) => {
					logger.warn({ err }, "poll sweep failed");
				});
			},
			onReady: () => {
				reconcile();
				stock.changed();
			},
			onSecret: (value) => scrubber.add(value),
			onSecurityEvent: async (event) => {
				if (await payouts?.owns(event.offerId)) {
					return; // a withdrawal this bot sent (never while the switch is off)
				}
				if (await payouts?.cancelling(event.offerId)) {
					return; // the bot made it and is taking it back already
				}
				if (await orderOffers?.owns(event.offerId)) {
					return; // it asks a player for the items of an order and gives nothing
				}
				// Not ours: someone else controls the account.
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

	startTicketsChat({ config, logger, steam });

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
	life.onStop("seat", () => {
		seat?.stop();
		record?.stop();
	});
	life.onStop("order offers", () => orderOffers?.stop(20_000));
	life.onStop("processor", () => processor?.stop(20_000));
	life.onStop("payouts", () => payouts?.stop(20_000));
	life.onStop("steam", () => steam.shutdown());

	const backend = new BackendClient(backendSettings(config));
	const stock = new StockReporter({
		backend,
		enabled: config.PAYOUTS_ENABLED,
		logger,
		steam: steam.payouts,
	});
	steam.payouts.onOfferChange(() => stock.changed());
	life.onStop("stock", () => stock.stop());
	const orders = new OfferProcessor({
		alert: (event, fields) => alert(event, fields),
		backend,
		escrowPolicy: config.ESCROW_POLICY,
		logger,
		steam,
	});
	processor = orders;
	const sender = new PayoutSender({
		alert: (event, fields) => alert(event, fields),
		backend,
		enabled: config.PAYOUTS_ENABLED,
		logger,
		onOffer: () => stock.changed(),
		onWork: () => seat?.work("withdrawal"),
		steam: steam.payouts,
		verify: { backend, steam },
	});
	payouts = sender;
	const asker = new OrderOfferSender({
		alert: (event, fields) => alert(event, fields),
		backend: backend.orderOffers,
		enabled: config.ORDER_OFFERS_ENABLED,
		logger,
		onAccepted: (order) => {
			orders.payAccepted(order);
		},
		onWork: () => seat?.work("order"),
		paused: () => steam.status.inventoryPaused,
		steam: steam.orderOffers,
	});
	orderOffers = asker;
	seat = idleSeat(config, orders, steam, logger);
	record = idleRecord(config, steam, logger);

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
		orderOffers: config.ORDER_OFFERS_ENABLED,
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

	// Which sent offers are ours; the start does not wait for it for long.
	await Promise.race([
		Promise.all([asker.load(), sender.load()]),
		sleep(OFFERS_WAIT_MS),
	]);
	if (life.stopping) {
		return;
	}
	steam.start();
	seat?.start();
	record?.start();
	timers.push(
		setInterval(() => {
			reconcile();
			orders.verifyPayments().catch((err: unknown) => {
				logger.warn({ err }, "payment verification failed");
			});
			verifyDelivered({
				backend,
				isStopped: () => life.stopping,
				log: logger,
				steam: steam.payouts,
			}).catch((err: unknown) => {
				logger.warn({ err }, "withdrawal verification failed");
			});
		}, config.RECONCILE_INTERVAL_MS),
		setInterval(() => {
			processor?.checkLate();
		}, LATE_CREDIT_CHECK_MS),
		setInterval(
			() => {
				sender.tick();
			},
			lookEvery(
				config.PAYOUTS_ENABLED,
				PAYOUT_INTERVAL_MS,
				config.RECONCILE_INTERVAL_MS
			)
		),
		setInterval(
			() => {
				asker.tick();
			},
			lookEvery(
				config.ORDER_OFFERS_ENABLED,
				ORDER_OFFER_INTERVAL_MS,
				config.RECONCILE_INTERVAL_MS
			)
		),
		setInterval(() => {
			stock.report();
		}, STOCK_INTERVAL_MS),
		setInterval(() => {
			monitor.tick();
		}, HEARTBEAT_INTERVAL_MS)
	);
	logger.info(
		{
			escrowPolicy: config.ESCROW_POLICY,
			healthPort: health.port,
			idling: seat !== null,
			instanceId: monitor.instanceId,
			orderOffers: config.ORDER_OFFERS_ENABLED,
			payouts: config.PAYOUTS_ENABLED,
			playingAppId: config.PLAYING_APP_ID,
			pollIntervalMs: config.POLL_INTERVAL_MS,
		},
		"trade bot started"
	);
}

main();
