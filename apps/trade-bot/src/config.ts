// Environment → validated config (zod). Secrets come only from the
// environment or from `<NAME>_FILE` secret files (Docker/K8s secrets); they
// are never logged — `loadConfig` returns them separately so the logger can
// scrub them from any output.
//
// The bot holds no identity_secret: it never confirms anything, so an offer
// that gives items away (PAYOUTS_ENABLED, off by default) does nothing until
// staff confirm it on the phone. In the recommended token-only mode it holds no
// password or shared_secret either: `bun run login` bootstraps the refresh
// token once, from a trusted machine.
import { readFileSync, statSync } from "node:fs";
import { z } from "zod";

/** The same rule as STEAM_ID64_RE in @hype/contracts, which the bot does without. */
const STEAMID64 = /^7656(?:119\d|120[0-2])\d{9}$/;
/** http is only allowed to these hosts (local / compose network). */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "server"]);
/** shared_secret from the maFile: base64 of 20 bytes. */
const STEAM_SECRET = /^[A-Za-z0-9+/]{27}=$/;
/** A game server address: four 0-255 numbers and a port. */
const IPV4_PORT =
	/^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d):([1-9]\d{0,4})$/;

/** A server's id on the site. */
const SERVER_ID = /^[0-9a-f]{24}$/;

export const SECRET_KEYS = [
	"STEAM_PASSWORD",
	"STEAM_SHARED_SECRET",
	"BOT_API_TOKEN",
	"BOT_HMAC_SECRET",
	"ALERT_WEBHOOK_URL",
] as const;

/** A server to idle on is set, by address or by its record on the site. */
export const idles = (config: {
	IDLE_SERVER?: string | undefined;
	IDLE_SERVER_ID?: string | undefined;
}): boolean => Boolean(config.IDLE_SERVER || config.IDLE_SERVER_ID);

/** https anywhere, http only to a local host; never credentials in the URL. */
export function isSafeBackendUrl(raw: string): boolean {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return false;
	}
	if (url.username || url.password) {
		return false;
	}
	return (
		url.protocol === "https:" ||
		(url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname))
	);
}

const bool = z
	.enum(["true", "false", "1", "0"])
	.transform((v) => v === "true" || v === "1");

const envSchema = z
	.object({
		/** Optional https webhook (Slack/Discord-compatible `{ text }`) for page-worthy events. */
		ALERT_WEBHOOK_URL: z
			.url()
			.refine(
				(u) => u.startsWith("https://"),
				"ALERT_WEBHOOK_URL must use https"
			)
			.optional(),
		/** The titan API the bot leases from and reports to. */
		BACKEND_URL: z
			.url()
			.refine(
				isSafeBackendUrl,
				"BACKEND_URL must use https (http only for localhost) and contain no credentials"
			),
		BOT_API_TOKEN: z
			.string()
			.min(32, "BOT_API_TOKEN must be at least 32 characters"),
		BOT_HMAC_SECRET: z
			.string()
			.min(32, "BOT_HMAC_SECRET must be at least 32 characters"),
		/** Expected SteamID64 of the bot account: the bot stops if it logs into another one. */
		BOT_STEAM_ID: z.string().regex(STEAMID64, "Invalid SteamID64"),
		/** Directory for the refresh token + poll data (0700/0600). "none" disables persistence. */
		DATA_DIR: z.string().min(1).default("./data"),
		ESCROW_POLICY: z.enum(["decline", "hold"]).default("decline"),
		/**
		 * One time: sets "Game details" of the bot's own Steam profile to Public,
		 * so everyone sees the game it plays. No other privacy setting changes.
		 */
		GAME_DETAILS_PUBLIC: bool.default(false),
		/** Loopback by default; the Docker image sets 0.0.0.0 (container network is the boundary). */
		HEALTH_HOST: z.string().default("127.0.0.1"),
		HEALTH_PORT: z.coerce.number().int().min(0).max(65_535).default(8080),
		/** Include bot state (login, polls, uptime) in /healthz bodies. */
		HEALTH_VERBOSE: bool.default(false),
		/** Back on the idle server this long after the last work. */
		IDLE_RESUME_MS: z.coerce
			.number()
			.int()
			.min(10_000)
			.default(2 * 60_000),
		/**
		 * "IPv4:port" of the game server the bot idles on while it has no work
		 * (the Idle server, #1332). With IDLE_SERVER_ID it is only the address
		 * until the live record is read. Set on the host only.
		 */
		IDLE_SERVER: z
			.string()
			.regex(IPV4_PORT, "IDLE_SERVER must be IPv4:port")
			.optional(),
		/** `serverId` of the idle server on the site: its address is read from there and followed. */
		IDLE_SERVER_ID: z
			.string()
			.regex(SERVER_ID, "IDLE_SERVER_ID must be 24 hex digits")
			.optional(),
		/** Name of the idle server in the log. */
		IDLE_SERVER_NAME: z.string().min(1).default("titan.tf HK | Idle"),
		/** Above this many keys in the bot inventory: stop taking orders until swept. */
		INVENTORY_HARD_CAP: z.coerce.number().int().min(1).default(200),
		/** Above this many keys in the bot inventory: alert (sweep to cold storage). */
		INVENTORY_SOFT_CAP: z.coerce.number().int().min(1).default(50),
		LOG_LEVEL: z
			.enum(["trace", "debug", "info", "warn", "error", "fatal"])
			.default("info"),
		/**
		 * The bot sends the trade offer that asks for an order's items, so the
		 * player only accepts it. Such an offer never gives an item. The server
		 * has its own switch.
		 */
		ORDER_OFFERS_ENABLED: bool.default(false),
		/**
		 * The bot sends approved gem withdrawals as Refined Metal. Off unless it
		 * is set: the bot then never sends an item, and any offer from its account
		 * that gives one is treated as an intruder's. The server has its own switch.
		 */
		PAYOUTS_ENABLED: bool.default(false),
		/** Trade offer poll interval (Steam rate limits: never below 30 s). */
		POLL_INTERVAL_MS: z.coerce.number().int().min(30_000).default(30_000),
		/** Steam app the bot shows as playing (440 = Team Fortress 2); 0 shows no game. */
		PLAYING_APP_ID: z.coerce.number().int().min(0).default(440),
		/** No game this long after another session of the account played or kicked the bot. */
		PLAYING_YIELD_MS: z.coerce
			.number()
			.int()
			.min(0)
			.default(30 * 60_000),
		RECONCILE_INTERVAL_MS: z.coerce
			.number()
			.int()
			.min(60_000)
			.default(5 * 60_000),
		STEAM_ACCOUNT_NAME: z.string().min(1),
		/** Legacy password fallback only (prefer token-only mode, see README). Steam passwords have ≥ 8 chars. */
		STEAM_PASSWORD: z.string().min(8).optional(),
		STEAM_SHARED_SECRET: z
			.string()
			.regex(
				STEAM_SECRET,
				"STEAM_SHARED_SECRET must be the base64 shared_secret"
			)
			.optional(),
		/** Refresh the Steam web session every N ms even if it did not expire. */
		WEB_SESSION_REFRESH_MS: z.coerce
			.number()
			.int()
			.min(5 * 60_000)
			.default(30 * 60_000),
	})
	.refine((c) => Boolean(c.STEAM_PASSWORD) === Boolean(c.STEAM_SHARED_SECRET), {
		message:
			"STEAM_PASSWORD and STEAM_SHARED_SECRET go together (or leave both unset for token-only mode)",
		path: ["STEAM_PASSWORD"],
	})
	.refine((c) => c.INVENTORY_SOFT_CAP <= c.INVENTORY_HARD_CAP, {
		message: "INVENTORY_SOFT_CAP must not exceed INVENTORY_HARD_CAP",
		path: ["INVENTORY_SOFT_CAP"],
	});

export type BotConfig = z.infer<typeof envSchema>;

/** Password + TOTP fallback configured (otherwise refresh-token only). */
export const hasPasswordLogin = (config: BotConfig): boolean =>
	Boolean(config.STEAM_PASSWORD && config.STEAM_SHARED_SECRET);

export class ConfigError extends Error {
	readonly issues: string[];
	constructor(issues: string[], options: { cause?: unknown } = {}) {
		super(`Invalid configuration:\n  - ${issues.join("\n  - ")}`, {
			cause: options.cause,
		});
		this.name = "ConfigError";
		this.issues = issues;
	}
}

/** Backend connection. */
export function backendSettings(config: BotConfig): {
	baseUrl: string;
	hmacSecret: string;
	token: string;
} {
	return {
		baseUrl: config.BACKEND_URL,
		hmacSecret: config.BOT_HMAC_SECRET,
		token: config.BOT_API_TOKEN,
	};
}

const KNOWN_KEYS = Object.keys(envSchema.shape);

export interface ConfigIo {
	/** File permission bits (for the secret-file check). */
	mode: (path: string) => number;
	readFile: (path: string) => string;
}

const defaultIo: ConfigIo = {
	mode: (p) => statSync(p).mode,
	readFile: (p) => readFileSync(p, "utf8"),
};

/** Resolve `<NAME>_FILE` for every key (file wins only when the plain var is unset). */
function resolveFiles(
	env: Record<string, string | undefined>,
	io: ConfigIo,
	warnings: string[]
): Record<string, string | undefined> {
	const out: Record<string, string | undefined> = { ...env };
	for (const key of KNOWN_KEYS) {
		const file = env[`${key}_FILE`];
		if (file && !env[key]) {
			out[key] = io.readFile(file).trim();
			// any group/other bit: other local users/services can read the secret
			if (io.mode(file) % 0o100 !== 0) {
				warnings.push(
					`${key}_FILE is readable by group/others; chown it to the bot user and chmod 400`
				);
			}
		}
	}
	return out;
}

export interface LoadedConfig {
	config: BotConfig;
	/** Secret values, for log scrubbing. */
	secrets: string[];
	/** Non-fatal problems to log at startup (never contain values). */
	warnings: string[];
}

export function loadConfig(
	env: Record<string, string | undefined> = process.env,
	io: Partial<ConfigIo> = {}
): LoadedConfig {
	const files = { ...defaultIo, ...io };
	const warnings: string[] = [];
	let resolved: Record<string, string | undefined>;
	try {
		resolved = resolveFiles(env, files, warnings);
	} catch (error) {
		throw new ConfigError(
			[
				`cannot read secret file: ${(error as NodeJS.ErrnoException).code ?? "error"}`,
			],
			{ cause: error }
		);
	}
	if (env.STEAM_IDENTITY_SECRET || env.STEAM_IDENTITY_SECRET_FILE) {
		warnings.push(
			"STEAM_IDENTITY_SECRET is no longer used (the bot never confirms trades): remove it from the bot host"
		);
	}
	if (env.TRADEBOT_MODE) {
		warnings.push(
			"TRADEBOT_MODE is no longer used (one bot takes orders and donations): remove it"
		);
	}
	// Empty strings count as unset (docker-compose `FOO=`).
	const cleaned = Object.fromEntries(
		Object.entries(resolved).filter(([, v]) => v !== undefined && v !== "")
	);
	const parsed = envSchema.safeParse(cleaned);
	if (!parsed.success) {
		// Only key names + messages: never echo received values.
		throw new ConfigError(
			parsed.error.issues.map(
				(i) => `${i.path.join(".") || "(root)"}: ${i.message}`
			)
		);
	}
	const config = parsed.data;
	if (config.ORDER_OFFERS_ENABLED) {
		warnings.push(
			"ORDER_OFFERS_ENABLED is on: the bot sends the trade offers that ask for an order's items"
		);
	}
	if (config.PAYOUTS_ENABLED) {
		warnings.push(
			"PAYOUTS_ENABLED is on: the bot sends approved withdrawals as trade offers"
		);
	}
	if (idles(config) && config.PLAYING_APP_ID === 0) {
		warnings.push(
			"The idle server is ignored while PLAYING_APP_ID is 0: set it to 440 to idle on the server"
		);
	}
	if (hasPasswordLogin(config)) {
		warnings.push(
			"password + shared_secret are configured: prefer token-only mode (`bun run login`, then remove them)"
		);
	}
	return {
		config,
		secrets: SECRET_KEYS.map((k) => config[k]).filter(
			(v): v is string => typeof v === "string" && v.length > 0
		),
		warnings,
	};
}
