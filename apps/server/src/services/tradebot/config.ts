// Trade bot configuration (pure: built from the typed server ENV in the
// router, or from literals in tests).
import { isSteamId64 } from "@hype/db/lib/steamid";

export interface TradebotConfig {
	/** Bot SteamID64 (offers must be sent to this account). */
	botSteamId: string;
	/** Bot, trade URL and secrets are all set (TRADEBOT_ENABLED may still be off). */
	configured: boolean;
	/** Feature on: bot configured and enabled. Also gates the bot API (kill switch). */
	enabled: boolean;
	/**
	 * New orders need a bot heartbeat younger than this (null = no check).
	 * A dead or paused bot closes the Keys flow instead of collecting offers nobody processes.
	 */
	heartbeatMaxAgeMs: number | null;
	/** Accepted HMAC keys for bot ↔ backend auth (several during a rotation; empty = bot API disabled). */
	hmacSecrets: string[];
	keysPerMonth: number;
	/** Discounted 12-month price in keys (null = 12 × keysPerMonth). */
	keysPerYear: number | null;
	/** USD cents per key written to the donation ledger. */
	keyValueCents: number;
	/** Hard cap on bot fulfilments per hour (limits damage of leaked bot credentials). */
	maxBotFulfilsPerHour: number;
	maxMonths: number;
	/** Order lifetime. */
	orderTtlMs: number;
	/** sha256 hex of the accepted bot bearer tokens (several during a rotation). */
	tokenSha256s: string[];
	tradeUrl: string;
}

/** Extra time after expiresAt during which an offer is still honoured (Steam/poll latency). */
export const ORDER_GRACE_MS = 2 * 60_000;
/** Max clock skew for signed bot requests. */
export const MAX_SKEW_MS = 5 * 60_000;
/** Plan shortcuts shown in the UI (filtered by maxMonths). */
export const PLAN_MONTHS = [1, 3, 6, 12] as const;
/** Default freshness of the bot heartbeat required to take new orders. */
export const HEARTBEAT_MAX_AGE_MS = 5 * 60_000;
/** A bot holding the lease must renew it within this window, else another instance may take over. */
export const LEASE_TTL_MS = 90_000;
/** An accepted order older than this is flagged as stuck (admin attention). */
export const STUCK_AFTER_MS = 30 * 60_000;

export interface TradebotEnv {
	TITAN_PLUS_KEYS_PER_MONTH?: number;
	TITAN_PLUS_KEYS_PER_YEAR?: number;
	TRADEBOT_API_TOKEN_SHA256?: string;
	TRADEBOT_BOT_STEAMID?: string;
	TRADEBOT_ENABLED?: boolean;
	TRADEBOT_HMAC_SECRET?: string;
	TRADEBOT_KEY_VALUE_CENTS?: number;
	TRADEBOT_MAX_FULFILS_PER_HOUR?: number;
	TRADEBOT_MAX_MONTHS?: number;
	TRADEBOT_ORDER_TTL_MINUTES?: number;
	TRADEBOT_TRADE_URL?: string;
}

const HEX64 = /^[a-f0-9]{64}$/iu;

/** Comma-separated list (rotation: "new,old"). */
const list = (raw: string | undefined): string[] =>
	(raw ?? "")
		.split(",")
		.map((v) => v.trim())
		.filter(Boolean);

export function tradebotConfigFromEnv(env: TradebotEnv): TradebotConfig {
	const botSteamId = env.TRADEBOT_BOT_STEAMID?.trim() ?? "";
	const tradeUrl = env.TRADEBOT_TRADE_URL?.trim() ?? "";
	const tokenSha256s = list(env.TRADEBOT_API_TOKEN_SHA256)
		.filter((h) => HEX64.test(h))
		.map((h) => h.toLowerCase());
	const hmacSecrets = list(env.TRADEBOT_HMAC_SECRET).filter(
		(s) => s.length >= 32
	);
	const configured =
		isSteamId64(botSteamId) &&
		tradeUrl.startsWith("https://steamcommunity.com/tradeoffer/new/") &&
		tokenSha256s.length > 0 &&
		hmacSecrets.length > 0;
	const keysPerMonth = env.TITAN_PLUS_KEYS_PER_MONTH ?? 1;
	const keysPerYear = env.TITAN_PLUS_KEYS_PER_YEAR ?? null;
	return {
		botSteamId,
		configured,
		enabled: env.TRADEBOT_ENABLED === true && configured,
		heartbeatMaxAgeMs: HEARTBEAT_MAX_AGE_MS,
		hmacSecrets,
		keysPerMonth,
		// A "discount" that is not cheaper than 12 monthly prices is ignored.
		keysPerYear:
			keysPerYear !== null && keysPerYear < 12 * keysPerMonth
				? keysPerYear
				: null,
		keyValueCents: env.TRADEBOT_KEY_VALUE_CENTS ?? 0,
		maxBotFulfilsPerHour: env.TRADEBOT_MAX_FULFILS_PER_HOUR ?? 30,
		maxMonths: env.TRADEBOT_MAX_MONTHS ?? 12,
		orderTtlMs: (env.TRADEBOT_ORDER_TTL_MINUTES ?? 30) * 60_000,
		tokenSha256s,
		tradeUrl,
	};
}

/**
 * Secrets for the bot API middleware. TRADEBOT_ENABLED=false is the kill
 * switch: the bot API answers 503 for every route (match, claim, fulfil, ...)
 * even while the secrets are still set.
 */
export function botApiSecrets(config: TradebotConfig): {
	hmacSecrets: string[];
	tokenSha256s: string[];
} {
	return config.enabled
		? { hmacSecrets: config.hmacSecrets, tokenSha256s: config.tokenSha256s }
		: { hmacSecrets: [], tokenSha256s: [] };
}

/**
 * Keys required for `months` of Titan+: every full year at the yearly price,
 * the remaining months at the monthly price but never more than one more
 * year. Never decreases when `months` grows.
 */
export function priceInKeys(months: number, config: TradebotConfig): number {
	const linear = months * config.keysPerMonth;
	const year = config.keysPerYear;
	if (!year || year >= 12 * config.keysPerMonth) {
		return linear;
	}
	const years = Math.floor(months / 12);
	const rest = months % 12;
	return years * year + Math.min(rest * config.keysPerMonth, year);
}

/** How the Keys tab behaves: bot flow, paused by the operator, or legacy manual instructions. */
export type TradebotMode = "bot" | "paused" | "manual";

export function publicConfig(config: TradebotConfig, botOnline = true) {
	let mode: TradebotMode = "manual";
	if (config.enabled) {
		mode = "bot";
	} else if (config.configured) {
		mode = "paused";
	}
	return {
		botOnline: config.enabled && botOnline,
		botSteamId: config.enabled ? config.botSteamId : "",
		enabled: config.enabled,
		keysPerMonth: config.keysPerMonth,
		keysPerYear: config.keysPerYear,
		maxMonths: config.maxMonths,
		mode,
		orderTtlMinutes: Math.round(config.orderTtlMs / 60_000),
		plans: PLAN_MONTHS.filter((m) => m <= config.maxMonths).map((months) => ({
			keys: priceInKeys(months, config),
			months,
		})),
		tradeUrl: config.enabled ? config.tradeUrl : "",
	};
}
export type TradebotPublicConfig = ReturnType<typeof publicConfig>;
