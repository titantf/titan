// Steam adapter: steam-user (CM login, refresh tokens, reconnects),
// steamcommunity (web session) and steam-tradeoffer-manager (polling +
// offers + GetTradeStatus). Implements SteamPort for the processor and
// exposes health status. Secrets stay in this module; nothing here logs them
// (and the logger scrubs them anyway, including the web session cookies
// reported through `onSecret`).
//
// Fail closed: every fatal condition goes to `handlers.onFatal` (the process
// exits non-zero) and no handler does anything once the bot is stopped.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Logger } from "pino";
import SteamTotp from "steam-totp";
import TradeOfferManager from "steam-tradeoffer-manager";
import SteamUser from "steam-user";
import SteamCommunity from "steamcommunity";

import { backoffDelay } from "./backoff";
import type { BotConfig } from "./config";
import { hasPasswordLogin } from "./config";
import type { HealthStatus } from "./health";
import type { SteamPort, TradeExchange } from "./processor";
import { STEAM_USER_OPTIONS } from "./steam-options";
import type { TokenStore } from "./token-store";
import type { OfferItem, OfferSnapshot } from "./validator";
import { KEY_MARKET_HASH_NAME, OfferState } from "./validator";

type TradeOffer = Parameters<Parameters<TradeOfferManager["getOffer"]>[1]>[1];

interface EconItemLike {
	amount?: number;
	app_data?: { def_index?: number | string; quality?: number | string };
	appid: number | string;
	assetid: number | string;
	contextid: number | string;
	descriptions?: { value?: string }[];
	market_hash_name?: string;
	marketable?: boolean | number;
	/** Exchange details only: asset id after the trade. */
	new_assetid?: number | string;
	tradable?: boolean | number;
}

/** EResult codes we react to (steam-user EResult). */
const EResult = {
	AccessDenied: 15,
	AccountLoginDeniedThrottle: 87,
	Expired: 27,
	InvalidPassword: 5,
	InvalidSignature: 98,
	LoggedInElsewhere: 6,
	RateLimitExceeded: 84,
	TwoFactorCodeMismatch: 88,
} as const;

const TOKEN_REJECTED = new Set<number>([
	EResult.AccessDenied,
	EResult.Expired,
	EResult.InvalidPassword,
	EResult.InvalidSignature,
]);
const THROTTLED = new Set<number>([
	EResult.RateLimitExceeded,
	EResult.AccountLoginDeniedThrottle,
]);

/** Kicked off by another login this often within the window → stop instead of flapping. */
const ELSEWHERE_MAX = 3;
const ELSEWHERE_WINDOW_MS = 10 * 60_000;

const STEAM_CALL_TIMEOUT_MS = 30_000;
const NOT_CRAFTABLE = /not usable in crafting/iu;

function withTimeout<T>(
	label: string,
	run: (resolve: (v: T) => void, reject: (e: unknown) => void) => void
): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(
			() => reject(new Error(`${label} timed out`)),
			STEAM_CALL_TIMEOUT_MS
		);
		run(
			(v) => {
				clearTimeout(timer);
				resolve(v);
			},
			(e) => {
				clearTimeout(timer);
				reject(e);
			}
		);
	});
}

const optional = <K extends string, V>(key: K, value: V | undefined) =>
	(value === undefined ? {} : { [key]: value }) as Partial<Record<K, V>>;

/** Item identity from Steam's descriptions (only present once descriptions loaded). */
export const mapItem = (i: EconItemLike): OfferItem => {
	const described = i.market_hash_name !== undefined;
	return {
		amount: i.amount === undefined ? 1 : Number(i.amount),
		appid: Number(i.appid),
		assetid: String(i.assetid),
		contextid: String(i.contextid),
		...optional("market_hash_name", i.market_hash_name),
		...optional(
			"tradable",
			i.tradable === undefined ? undefined : Boolean(Number(i.tradable))
		),
		...(described
			? {
					craftable: !(i.descriptions ?? []).some((d) =>
						NOT_CRAFTABLE.test(d?.value ?? "")
					),
					marketable: Boolean(Number(i.marketable ?? 0)),
					...optional(
						"defIndex",
						i.app_data?.def_index === undefined
							? undefined
							: String(i.app_data.def_index)
					),
					...optional(
						"quality",
						i.app_data?.quality === undefined
							? undefined
							: String(i.app_data.quality)
					),
				}
			: {}),
	};
};

export function snapshotOffer(offer: TradeOffer): OfferSnapshot {
	const created = offer.created as Date | null | undefined;
	return {
		createdAt: created ? created.getTime() : null,
		fromRealTimeTrade: Boolean(offer.fromRealTimeTrade),
		glitched: offer.isGlitched(),
		id: String(offer.id),
		isOurOffer: Boolean(offer.isOurOffer),
		itemsToGive: (offer.itemsToGive as unknown as EconItemLike[]).map(mapItem),
		itemsToReceive: (offer.itemsToReceive as unknown as EconItemLike[]).map(
			mapItem
		),
		message: offer.message ?? "",
		partner: offer.partner.getSteamID64(),
		state: offer.state,
	};
}

/** Cookie values (and the access token inside steamLoginSecure) are credentials. */
export function sessionSecrets(cookies: string[]): string[] {
	const out: string[] = [];
	for (const cookie of cookies) {
		const value = cookie.split(";")[0]?.split("=").slice(1).join("=") ?? "";
		if (!value) {
			continue;
		}
		out.push(value);
		const decoded = decodeURIComponent(value);
		out.push(decoded);
		// steamLoginSecure = <steamid>||<JWT access token>
		const [, jwt] = decoded.split("||");
		if (jwt) {
			out.push(jwt);
		}
	}
	return out;
}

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
	/** Compromise signal: the bot never sends offers, so any sent offer is an intruder's. */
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

/** Sent offers still able to move items. */
const LIVE_SENT_STATES = new Set<number>([
	OfferState.Active,
	OfferState.CreatedNeedsConfirmation,
	OfferState.InEscrow,
]);

export class SteamBot implements SteamPort {
	private readonly client: SteamUser;
	private readonly community: SteamCommunity;
	private readonly manager: TradeOfferManager;
	private readonly config: BotConfig;
	private readonly log: Logger;
	private readonly tokens: TokenStore;
	private readonly handlers: SteamBotHandlers;
	private readonly factories: SteamFactories;
	private readonly pollDataFile: string | null;
	private usingRefreshToken = false;
	private loginAttempt = 0;
	private reloginTimer: ReturnType<typeof setTimeout> | null = null;
	private webRefreshTimer: ReturnType<typeof setInterval> | null = null;
	private lastWebLogOn = 0;
	private readonly elsewhere: number[] = [];
	private stopped = false;

	/** Read through methods: these flags change from event handlers. */
	isStopped(): boolean {
		return this.stopped;
	}

	private loggedInWithToken(): boolean {
		return this.usingRefreshToken;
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
	}) {
		this.config = options.config;
		this.log = options.logger;
		this.tokens = options.tokens;
		this.handlers = options.handlers;
		this.factories = { ...realFactories, ...options.factories };
		this.pollDataFile =
			options.config.DATA_DIR === "none"
				? null
				: join(options.config.DATA_DIR, "poll-data.json");

		this.client = this.factories.client();
		this.community = this.factories.community();
		this.manager = this.factories.manager({
			community: this.community,
			pollData: this.loadPollData(),
			pollInterval: this.config.POLL_INTERVAL_MS,
			steam: this.client,
		});
		this.wire();
	}

	/* ------------------------------- lifecycle ------------------------------ */

	start(): void {
		this.logOn();
		if (this.isStopped()) {
			return;
		}
		this.webRefreshTimer = setInterval(() => {
			this.refreshWebSession("scheduled");
		}, this.config.WEB_SESSION_REFRESH_MS);
	}

	shutdown(): void {
		if (this.isStopped()) {
			return;
		}
		this.stopped = true;
		this.status.shuttingDown = true;
		if (this.reloginTimer) {
			clearTimeout(this.reloginTimer);
		}
		if (this.webRefreshTimer) {
			clearInterval(this.webRefreshTimer);
		}
		// shutdown() keeps pollInterval: a late setCookies would restart polling.
		this.manager.pollInterval = -1;
		this.manager.shutdown();
		this.client.logOff();
	}

	private fatal(reason: string, fields: Record<string, unknown> = {}): void {
		this.shutdown();
		this.handlers.onFatal(reason, fields);
	}

	private logOn(): void {
		if (this.isStopped()) {
			return;
		}
		const refreshToken = this.tokens.read();
		this.usingRefreshToken = Boolean(refreshToken);
		if (!(refreshToken || hasPasswordLogin(this.config))) {
			this.fatal("no-refresh-token", {
				hint: "run `bun run login` to store a refresh token",
			});
			return;
		}
		this.log.info(
			{ method: refreshToken ? "refresh-token" : "password+totp" },
			"logging on to Steam"
		);
		if (refreshToken) {
			this.client.logOn({ refreshToken });
		} else {
			this.client.logOn({
				accountName: this.config.STEAM_ACCOUNT_NAME,
				password: this.config.STEAM_PASSWORD as string,
				twoFactorCode: this.factories.totp(
					this.config.STEAM_SHARED_SECRET as string
				),
			});
		}
	}

	private scheduleRelogin(baseMs: number, reason: string): void {
		if (this.isStopped() || this.reloginTimer) {
			return;
		}
		const delay = backoffDelay(this.loginAttempt, {
			baseMs,
			maxMs: 30 * 60_000,
		});
		this.loginAttempt += 1;
		this.log.warn({ delayMs: delay, reason }, "scheduling Steam re-login");
		this.reloginTimer = setTimeout(() => {
			this.reloginTimer = null;
			this.logOn();
		}, delay);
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

	private loadPollData(): unknown {
		if (!(this.pollDataFile && existsSync(this.pollDataFile))) {
			return undefined;
		}
		try {
			return JSON.parse(readFileSync(this.pollDataFile, "utf8"));
		} catch {
			return undefined;
		}
	}

	private onLoggedInElsewhere(): void {
		const now = Date.now();
		this.elsewhere.push(now);
		while (
			this.elsewhere.length > 0 &&
			now - (this.elsewhere[0] as number) > ELSEWHERE_WINDOW_MS
		) {
			this.elsewhere.shift();
		}
		if (this.elsewhere.length >= ELSEWHERE_MAX) {
			// Another bot (or a person) keeps using this account: stop flapping.
			this.fatal("logged-in-elsewhere-repeatedly", {
				count: this.elsewhere.length,
			});
			return;
		}
		this.scheduleRelogin(60_000, "logged-in-elsewhere");
	}

	private reportSentOffer(offer: TradeOffer): void {
		if (this.isStopped() || !LIVE_SENT_STATES.has(offer.state)) {
			return;
		}
		this.handlers.onSecurityEvent({
			kind: "sent-offer",
			offerId: String(offer.id),
			state: offer.state,
		});
	}

	private wire(): void {
		const { client, community, manager } = this;

		client.on("loggedOn", () => {
			if (this.isStopped()) {
				return;
			}
			this.loginAttempt = 0;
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
		});

		client.on("refreshToken", (token: string) => {
			if (this.isStopped()) {
				return;
			}
			try {
				this.tokens.write(token);
				this.log.info("refresh token persisted");
			} catch (error) {
				this.log.error({ err: error }, "could not persist refresh token");
			}
		});

		client.on("steamGuard", (domain, callback, lastCodeWrong) => {
			if (this.isStopped()) {
				return;
			}
			if (domain) {
				this.fatal("email-steam-guard", {
					hint: "a mobile authenticator is required",
				});
				return;
			}
			const secret = this.config.STEAM_SHARED_SECRET;
			if (!secret) {
				this.fatal("steam-guard-code-required", {
					hint: "run `bun run login` to store a refresh token",
				});
				return;
			}
			// Mobile code rejected (clock drift or reused code): wait for the next 30 s window.
			const delay = lastCodeWrong ? 31_000 : 0;
			setTimeout(() => {
				if (!this.isStopped()) {
					callback(this.factories.totp(secret));
				}
			}, delay);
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
			});
		});

		client.on("disconnected", (eresult, msg) => {
			this.status.loggedOn = false;
			// steam-user reconnects by itself (autoRelogin) for non-fatal disconnects.
			this.log.warn({ eresult, msg }, "disconnected from Steam");
		});

		client.on("error", (err) => {
			this.status.loggedOn = false;
			if (this.isStopped()) {
				return;
			}
			const eresult = (err as { eresult?: number }).eresult ?? 0;
			this.log.error({ eresult, message: err.message }, "Steam client error");
			if (this.loggedInWithToken() && TOKEN_REJECTED.has(eresult)) {
				this.tokens.clear();
				if (!hasPasswordLogin(this.config)) {
					// token-only mode: never fall back to a password the host does not have
					this.fatal("refresh-token-rejected", {
						eresult,
						hint: "run `bun run login` to store a new refresh token",
					});
					return;
				}
				this.log.warn("refresh token rejected; falling back to password login");
				this.scheduleRelogin(5000, "token-rejected");
			} else if (THROTTLED.has(eresult)) {
				this.scheduleRelogin(10 * 60_000, "rate-limited");
			} else if (eresult === EResult.LoggedInElsewhere) {
				this.onLoggedInElsewhere();
			} else if (eresult === EResult.InvalidPassword) {
				// wrong credentials: keep trying slowly (operator must fix the secret)
				this.scheduleRelogin(30 * 60_000, "invalid-password");
			} else {
				this.scheduleRelogin(10_000, "error");
			}
		});

		community.on("sessionExpired", () =>
			this.refreshWebSession("community-expired")
		);
		manager.on("sessionExpired", () =>
			this.refreshWebSession("manager-expired")
		);

		manager.on("pollData", (data: unknown) => {
			if (this.isStopped() || !this.pollDataFile) {
				return;
			}
			try {
				writeFileSync(this.pollDataFile, JSON.stringify(data), { mode: 0o600 });
			} catch (error) {
				this.log.warn({ err: error }, "could not save poll data");
			}
		});

		manager.on("pollSuccess", () => {
			if (this.isStopped()) {
				return;
			}
			this.status.lastPollSuccessAt = Date.now();
			if (this.status.pollFailures > 0) {
				this.log.info({ after: this.status.pollFailures }, "polling recovered");
			}
			this.status.pollFailures = 0;
			manager.pollInterval = this.config.POLL_INTERVAL_MS;
		});

		manager.on("pollFailure", (err) => {
			if (this.isStopped()) {
				return;
			}
			this.status.pollFailures += 1;
			// Steam outage / rate limit: back off the poll interval (never below the configured one).
			manager.pollInterval = Math.max(
				this.config.POLL_INTERVAL_MS,
				backoffDelay(this.status.pollFailures, {
					baseMs: this.config.POLL_INTERVAL_MS,
					maxMs: 10 * 60_000,
				})
			);
			this.log.warn(
				{
					failures: this.status.pollFailures,
					message: err.message,
					nextPollMs: manager.pollInterval,
				},
				"trade offer poll failed"
			);
		});

		manager.on("newOffer", (offer: TradeOffer) => {
			if (this.isStopped()) {
				return;
			}
			this.handlers.onNewOffer(snapshotOffer(offer));
		});

		manager.on("sentOfferChanged", (offer: TradeOffer) =>
			this.reportSentOffer(offer)
		);

		manager.on(
			"offerList",
			(_filter, sent: TradeOffer[], received: TradeOffer[]) => {
				if (this.isStopped()) {
					return;
				}
				for (const offer of sent) {
					this.reportSentOffer(offer);
				}
				this.handlers.onPollOffers(received.map(snapshotOffer));
			}
		);
	}

	private scheduleWebRetry(): void {
		setTimeout(() => this.refreshWebSession("setCookies-retry"), 60_000);
	}

	/* ------------------------------- SteamPort ------------------------------ */

	private fetchOffer(offerId: string): Promise<TradeOffer> {
		return withTimeout<TradeOffer>("getOffer", (resolve, reject) =>
			this.manager.getOffer(offerId, (err, offer) =>
				err ? reject(err) : resolve(offer)
			)
		);
	}

	async getOffer(offerId: string): Promise<OfferSnapshot> {
		return snapshotOffer(await this.fetchOffer(offerId));
	}

	async getEscrowDays(offerId: string): Promise<{ me: number; them: number }> {
		const offer = await this.fetchOffer(offerId);
		return withTimeout("getUserDetails", (resolve, reject) =>
			offer.getUserDetails((err, me, them) =>
				err
					? reject(err)
					: resolve({
							me: Number(me.escrowDays) || 0,
							them: Number(them.escrowDays) || 0,
						})
			)
		);
	}

	async accept(offerId: string): Promise<"accepted" | "pending" | "escrow"> {
		const offer = await this.fetchOffer(offerId);
		// Last line of defence: never accept anything that gives items away.
		if (offer.itemsToGive.length > 0 || offer.isOurOffer) {
			throw new Error("refusing to accept an offer that gives items");
		}
		return withTimeout("accept", (resolve, reject) =>
			offer.accept(false, (err, status) =>
				err ? reject(err) : resolve(status)
			)
		);
	}

	async decline(offerId: string): Promise<void> {
		const offer = await this.fetchOffer(offerId);
		await withTimeout<void>("decline", (resolve, reject) =>
			offer.decline((err) => (err ? reject(err) : resolve()))
		);
	}

	/** Cancel an offer sent from the bot account (compromise response; needs no confirmation). */
	async cancelSentOffer(offerId: string): Promise<void> {
		const offer = await this.fetchOffer(offerId);
		if (!offer.isOurOffer) {
			return;
		}
		await withTimeout<void>("cancel", (resolve, reject) =>
			offer.cancel((err) => (err ? reject(err) : resolve()))
		);
	}

	/** GetTradeStatus of the exchange behind an accepted offer, with the received items' new asset ids. */
	async getExchange(offerId: string): Promise<TradeExchange> {
		const offer = await this.fetchOffer(offerId);
		const tradeId = offer.tradeID;
		if (!tradeId) {
			throw new Error("no trade id yet");
		}
		return withTimeout<TradeExchange>("getExchangeDetails", (resolve, reject) =>
			(
				offer as unknown as {
					getExchangeDetails: (
						getDetailsIfFailed: boolean,
						cb: (
							err: Error | null,
							status: number,
							initTime: Date,
							received: EconItemLike[],
							given: EconItemLike[]
						) => void
					) => void;
				}
			).getExchangeDetails(true, (err, status, _init, received, given) => {
				if (err) {
					reject(err);
					return;
				}
				if (given.length > 0) {
					reject(new Error("exchange shows items given by the bot"));
					return;
				}
				resolve({
					received: received.map((i) =>
						mapItem({ ...i, assetid: i.new_assetid ?? i.assetid })
					),
					status,
					tradeId: String(tradeId),
				});
			})
		);
	}

	/** Keys currently in the bot's TF2 inventory (inventory watchdog). */
	countKeys(): Promise<number> {
		return withTimeout<number>("getInventoryContents", (resolve, reject) =>
			this.manager.getInventoryContents(440, 2, false, (err, inventory) =>
				err
					? reject(err)
					: resolve(
							(inventory as unknown as EconItemLike[]).filter(
								(i) => i.market_hash_name === KEY_MARKET_HASH_NAME
							).length
						)
			)
		);
	}
}
