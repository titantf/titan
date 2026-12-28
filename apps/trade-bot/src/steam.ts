// Steam adapter: steam-user (CM login, refresh tokens, reconnects),
// steamcommunity (web session) and steam-tradeoffer-manager (polling +
// offers + GetTradeStatus). Implements SteamPort for the processor and
// exposes health status. Secrets stay in this module and steam-logon.ts; nothing there logs them
// (and the logger scrubs them anyway, including the web session cookies
// reported through `onSecret`).
//
// Fail closed: every fatal condition goes to `handlers.onFatal` (the process
// exits non-zero) and no handler does anything once the bot is stopped.
import type { Logger } from "pino";
import SteamTotp from "steam-totp";
import TradeOfferManager from "steam-tradeoffer-manager";
import SteamUser from "steam-user";
import SteamCommunity from "steamcommunity";

import { Backpack, countKeysIn, holdsAssets } from "./backpack";
import { type BotConfig, idles } from "./config";
import { GameDetails, type PrivacyCommunity } from "./game-details";
import type { HealthStatus } from "./health";
import { idleServerGame } from "./idle-seat";
import { PlayingStatus } from "./playing";
import { SteamLogon } from "./steam-logon";
import { sessionSecrets } from "./steam-mapping";
import { SteamOffers } from "./steam-offers";
import { STEAM_USER_OPTIONS } from "./steam-options";
import { type AskingManager, SteamOrderOffers } from "./steam-order-offers";
import { type PayoutManager, SteamPayouts } from "./steam-payouts";
import { SteamPolling } from "./steam-polling";
import type { TokenStore } from "./token-store";
import type { SteamPort, TradeExchange } from "./trade-wait";
import type { OfferSnapshot } from "./validator";

export { mapItem, sessionSecrets, snapshotOffer } from "./steam-mapping";

export interface SecurityEvent {
	kind: "sent-offer";
	offerId: string;
	state: number;
}

export interface SteamBotHandlers {
	/** Unrecoverable: stop everything, exit non-zero. */
	onFatal: (reason: string, fields?: Record<string, unknown>) => void;
	onNewOffer: (offer: OfferSnapshot) => void;
	onPollOffers: (offers: OfferSnapshot[]) => void;
	onReady: () => void;
	/** A runtime credential (web session cookie, access token) to scrub from logs. */
	onSecret: (value: string) => void;
	/** An offer sent from the bot's account: an intruder's, unless the bot made it. */
	onSecurityEvent: (event: SecurityEvent) => void;
}

/** Library constructors (replaced by fakes in tests). */
export interface SteamFactories {
	client: () => SteamUser;
	community: () => SteamCommunity;
	manager: (options: {
		community: SteamCommunity;
		pollData: unknown;
		pollInterval: number;
		steam: SteamUser;
	}) => TradeOfferManager;
	totp: (sharedSecret: string) => string;
}

const realFactories: SteamFactories = {
	client: () => new SteamUser({ ...STEAM_USER_OPTIONS }),
	community: () => new SteamCommunity(),
	manager: (o) =>
		new TradeOfferManager({
			community: o.community,
			dataDirectory: null,
			language: "en", // load asset descriptions (market_hash_name, tradable, craftability)
			pollData: o.pollData,
			pollInterval: o.pollInterval,
			savePollData: false,
			steam: o.steam,
		}),
	totp: (secret) => SteamTotp.generateAuthCode(secret),
};

export class SteamBot implements SteamPort {
	private readonly client: SteamUser;
	private readonly community: SteamCommunity;
	private readonly manager: TradeOfferManager;
	/** Logs on with the refresh token or the password, and again after an error. */
	private readonly logon: SteamLogon;
	/** The poll loop's events and its saved state. */
	private readonly polling: SteamPolling;
	/** Calls on one trade offer. */
	private readonly offers: SteamOffers;
	/** The only reader of the bot's own items: Steam refuses two reads at once. */
	private readonly backpack: Backpack;
	/** The only way to send an item; refuses while PAYOUTS_ENABLED is off. */
	readonly payouts: SteamPayouts;
	/** Asks players for items, never gives one; refuses while ORDER_OFFERS_ENABLED is off. */
	readonly orderOffers: SteamOrderOffers;
	private readonly config: BotConfig;
	private readonly gameDetails: GameDetails;
	private readonly log: Logger;
	private readonly handlers: SteamBotHandlers;
	private readonly factories: SteamFactories;
	private webRefreshTimer: ReturnType<typeof setInterval> | null = null;
	private lastWebLogOn = 0;
	private stopped = false;
	/** steam-user empties its friends list on every sign-on and sign-off. */
	private friendsLoaded = false;
	/** The game shown; the idle seat (idle-seat.ts) takes it off for work. */
	readonly playing: PlayingStatus;

	/** Read through a method: `stopped` changes from event handlers. */
	isStopped(): boolean {
		return this.stopped;
	}

	readonly status: HealthStatus = {
		inventoryPaused: false,
		lastPollSuccessAt: null,
		loggedOn: false,
		pollFailures: 0,
		shuttingDown: false,
		startedAt: Date.now(),
		webSessionAt: null,
	};

	constructor(options: {
		config: BotConfig;
		factories?: Partial<SteamFactories>;
		handlers: SteamBotHandlers;
		logger: Logger;
		tokens: TokenStore;
		/** Tests shorten the wait for Steam's first playingState. */
		playingStateGraceMs?: number;
	}) {
		this.config = options.config;
		this.log = options.logger;
		this.handlers = options.handlers;
		this.factories = { ...realFactories, ...options.factories };
		this.polling = new SteamPolling({
			config: this.config,
			handlers: this.handlers,
			isStopped: () => this.isStopped(),
			log: this.log,
			status: this.status,
		});

		this.client = this.factories.client();
		this.community = this.factories.community();
		this.manager = this.factories.manager({
			community: this.community,
			pollData: this.polling.loadPollData(),
			pollInterval: this.config.POLL_INTERVAL_MS,
			steam: this.client,
		});
		this.offers = new SteamOffers(this.manager);
		this.gameDetails = new GameDetails({
			community: this.community as unknown as PrivacyCommunity,
			config: this.config,
			log: this.log,
		});
		this.backpack = new Backpack({ log: this.log, manager: this.manager });
		this.payouts = new SteamPayouts({
			backpack: this.backpack,
			enabled: this.config.PAYOUTS_ENABLED,
			isStopped: () => this.isStopped(),
			manager: this.manager as unknown as PayoutManager,
		});
		this.orderOffers = new SteamOrderOffers({
			enabled: this.config.ORDER_OFFERS_ENABLED,
			isStopped: () => this.isStopped(),
			manager: this.manager as unknown as AskingManager,
		});
		const { IDLE_SERVER: idle, PLAYING_APP_ID: appId } = this.config;
		// Only the record's id is set: no game until its address is read.
		const unread = this.config.IDLE_SERVER_ID ? null : undefined;
		this.playing = new PlayingStatus({
			appId,
			canPlay: () => !this.isStopped() && this.status.loggedOn,
			game: idle ? idleServerGame(appId, idle) : unread,
			graceMs: options.playingStateGraceMs,
			label: idles(this.config) ? this.config.IDLE_SERVER_NAME : undefined,
			log: this.log,
			send: (apps) => this.client.gamesPlayed(apps as never),
			yieldMs: this.config.PLAYING_YIELD_MS,
		});
		this.logon = new SteamLogon({
			client: this.client,
			config: this.config,
			factories: this.factories,
			fatal: (reason, fields) => this.fatal(reason, fields),
			isStopped: () => this.isStopped(),
			log: this.log,
			playing: this.playing,
			status: this.status,
			tokens: options.tokens,
		});
		this.wire();
	}

	/* ------------------------------- lifecycle ------------------------------ */

	start(): void {
		this.logon.logOn();
		if (this.isStopped()) {
			return;
		}
		this.webRefreshTimer = setInterval(() => {
			this.refreshWebSession("scheduled");
		}, this.config.WEB_SESSION_REFRESH_MS);
		this.playing.start();
	}

	shutdown(): void {
		if (this.isStopped()) {
			return;
		}
		this.stopped = true;
		this.status.shuttingDown = true;
		this.logon.stop();
		if (this.webRefreshTimer) {
			clearInterval(this.webRefreshTimer);
		}
		this.playing.stop();
		// shutdown() keeps pollInterval: a late setCookies would restart polling.
		this.manager.pollInterval = -1;
		this.manager.shutdown();
		this.client.logOff();
	}

	private fatal(reason: string, fields: Record<string, unknown> = {}): void {
		this.shutdown();
		this.handlers.onFatal(reason, fields);
	}

	/** Never throws: webLogOn() throws synchronously while disconnected (steamID null). */
	private refreshWebSession(reason: string): void {
		if (this.isStopped()) {
			return;
		}
		if (!(this.client.steamID && this.status.loggedOn)) {
			this.log.debug({ reason }, "not logged on; web session refresh skipped");
			return;
		}
		const now = Date.now();
		if (now - this.lastWebLogOn < 60_000) {
			return; // throttle
		}
		this.lastWebLogOn = now;
		this.log.info({ reason }, "refreshing Steam web session");
		try {
			this.client.webLogOn();
		} catch (error) {
			this.log.warn({ err: error, reason }, "web session refresh failed");
		}
	}

	private wire(): void {
		const { client, community, manager } = this;

		client.on("loggedOn", () => {
			if (this.isStopped()) {
				return;
			}
			this.logon.succeeded();
			this.friendsLoaded = false;
			this.status.loggedOn = true;
			const steamId = client.steamID?.getSteamID64();
			if (steamId !== this.config.BOT_STEAM_ID) {
				this.fatal("wrong-steam-account", {
					expected: this.config.BOT_STEAM_ID,
					steamId,
				});
				return;
			}
			this.log.info({ steamId }, "logged on to Steam");
			// steam-user resets the persona and game on every logon.
			try {
				client.setPersona(SteamUser.EPersonaState.Online);
			} catch (error) {
				this.log.warn({ err: error }, "could not set the persona state");
			}
			this.playing.loggedOn();
		});

		client.on("friendsList", () => {
			this.friendsLoaded = true;
		});

		client.on("playingState", (blocked: boolean, playingApp: number) => {
			if (!this.isStopped()) {
				this.playing.onPlayingState(blocked, playingApp);
			}
		});

		client.on("webSession", (_sessionId, cookies: string[]) => {
			// webLogOn() resolves asynchronously and can land after shutdown/logOff.
			if (this.isStopped()) {
				return;
			}
			for (const secret of sessionSecrets(cookies)) {
				this.handlers.onSecret(secret);
			}
			manager.setCookies(cookies, (err) => {
				if (this.isStopped()) {
					return;
				}
				if (err) {
					this.log.error({ err }, "setCookies failed");
					this.scheduleWebRetry();
					return;
				}
				this.status.webSessionAt = Date.now();
				this.log.info("web session ready, trade offer polling active");
				this.handlers.onReady();
				this.gameDetails.apply();
			});
		});

		client.on("disconnected", (eresult, msg) => {
			this.friendsLoaded = false;
			this.status.loggedOn = false;
			// steam-user reconnects by itself (autoRelogin) for non-fatal disconnects.
			this.log.warn({ eresult, msg }, "disconnected from Steam");
		});

		this.logon.wire();

		community.on("sessionExpired", () =>
			this.refreshWebSession("community-expired")
		);
		manager.on("sessionExpired", () =>
			this.refreshWebSession("manager-expired")
		);

		this.polling.wire(manager);
	}

	private scheduleWebRetry(): void {
		setTimeout(() => this.refreshWebSession("setCookies-retry"), 60_000);
	}

	/* ------------------------------- SteamPort ------------------------------ */

	getOffer(offerId: string): Promise<OfferSnapshot> {
		return this.offers.getOffer(offerId);
	}

	getEscrowDays(offerId: string): Promise<{ me: number; them: number }> {
		return this.offers.getEscrowDays(offerId);
	}

	/** Never accepts anything that gives items away. */
	accept(offerId: string): Promise<"accepted" | "pending" | "escrow"> {
		return this.offers.accept(offerId);
	}

	decline(offerId: string): Promise<void> {
		return this.offers.decline(offerId);
	}

	cancelSentOffer(offerId: string): Promise<void> {
		return this.offers.cancelSentOffer(offerId);
	}

	getExchange(offerId: string): Promise<TradeExchange> {
		return this.offers.getExchange(offerId);
	}

	/** Keys currently in the bot's TF2 inventory (inventory watchdog). */
	async countKeys(): Promise<number> {
		return countKeysIn(await this.backpack.read());
	}

	/** Whether the received items are in the bot's backpack (credit waits until they are). */
	async hasAssets(assetIds: string[]): Promise<boolean> {
		return holdsAssets(await this.backpack.read(), assetIds);
	}

	/** Chat messages from Steam friends (tickets-chat.ts). */
	onFriendMessage(handler: (steamId: string, text: string) => void): void {
		this.client.chat.on("friendMessage", (m) => {
			if (!this.isStopped()) {
				handler(m.steamid_friend.getSteamID64(), m.message_no_bbcode);
			}
		});
	}

	/**
	 * Send a chat message. False when the account is not a friend, so it cannot
	 * get one. Throws while the friends list is not loaded: nobody can tell then.
	 */
	async sendFriendMessage(steamId: string, text: string): Promise<boolean> {
		const { client } = this;
		if (!(this.status.loggedOn && this.friendsLoaded)) {
			throw new Error("the Steam friends list is not loaded");
		}
		if (client.myFriends[steamId] !== SteamUser.EFriendRelationship.Friend) {
			return false;
		}
		await client.chat.sendFriendMessage(steamId, text);
		return true;
	}
}
