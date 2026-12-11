// Environment → validated config (zod). Values come from the environment or
// from `<NAME>_FILE` secret files (Docker secrets). The only secret is
// BOT_API_TOKEN; it is never logged.
//
// The running bot holds no Discord bot token: it only answers interactions
// that Discord signs with the application's key (DISCORD_PUBLIC_KEY).
import { readFileSync, statSync } from "node:fs";
import { z } from "zod";

/**
 * http is only allowed to the machine itself. A bare name such as `api` can
 * resolve to another host through a resolver search domain, and the bearer
 * token would travel there in cleartext.
 */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1"]);
const HEX64 = /^[0-9a-f]{64}$/iu;
const HEX_COLOR = /^#[0-9a-f]{6}$/iu;

/** https anywhere, http only to localhost or 127.0.0.1; never credentials, a path or a query in the URL. */
export function isSafeOrigin(raw: string): boolean {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return false;
	}
	if (url.username || url.password || url.search || url.hash) {
		return false;
	}
	if (url.pathname !== "/" && url.pathname !== "") {
		return false;
	}
	return (
		url.protocol === "https:" ||
		(url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname))
	);
}

const origin = (name: string) =>
	z
		.string()
		.refine(
			isSafeOrigin,
			`${name} must be an origin (https; http only for localhost or 127.0.0.1) with no path or credentials`
		)
		.transform((u) => new URL(u).origin);

const envSchema = z.object({
	/** How long one backend call may take. Discord drops an interaction after 3 s. */
	BACKEND_TIMEOUT_MS: z.coerce.number().int().min(200).max(2800).default(2500),
	BACKEND_URL: origin("BACKEND_URL"),
	BOT_API_TOKEN: z
		.string()
		.min(32, "BOT_API_TOKEN must be at least 32 characters"),
	DISCORD_PUBLIC_KEY: z
		.string()
		.regex(HEX64, "DISCORD_PUBLIC_KEY must be the 64 hex character public key"),
	EMBED_COLOR: z
		.string()
		.regex(HEX_COLOR, "EMBED_COLOR must look like #4bdeff")
		.default("#4bdeff"),
	/**
	 * /rank and /leaderboard answer with image cards ("on") or with the
	 * embeds only ("off"), e.g. to rule the cards out while debugging.
	 */
	IMAGE_CARDS: z.enum(["on", "off"]).default("on"),
	/** Loopback by default; the Docker image sets 0.0.0.0 (container network is the boundary). */
	HOST: z.string().min(1).default("127.0.0.1"),
	PORT: z.coerce.number().int().min(0).max(65_535).default(8080),
	SITE_NAME: z.string().min(1).max(40).default("Hype"),
	/** Public website origin used in buttons and embed links. */
	SITE_URL: origin("SITE_URL"),
});

export type BotConfig = z.infer<typeof envSchema>;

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

/** Resolve `<NAME>_FILE` for every key. Setting both NAME and NAME_FILE is refused. */
function resolveFiles(
	env: Record<string, string | undefined>,
	io: ConfigIo,
	warnings: string[]
): Record<string, string | undefined> {
	const out: Record<string, string | undefined> = { ...env };
	for (const key of KNOWN_KEYS) {
		const file = env[`${key}_FILE`];
		if (!file) {
			continue;
		}
		if (env[key]) {
			throw new ConfigError([`both ${key} and ${key}_FILE are set`]);
		}
		out[key] = io.readFile(file).trim();
		// any group/other bit: other local users/services can read the secret
		if (key === "BOT_API_TOKEN" && io.mode(file) % 0o100 !== 0) {
			warnings.push(
				`${key}_FILE is readable by group/others; chown it to the bot user and chmod 400`
			);
		}
	}
	return out;
}

export interface LoadedConfig {
	config: BotConfig;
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
		if (error instanceof ConfigError) {
			throw error;
		}
		throw new ConfigError(
			[
				`cannot read secret file: ${(error as NodeJS.ErrnoException).code ?? "error"}`,
			],
			{ cause: error }
		);
	}
	// Empty strings (a blank line in .env) count as unset.
	const cleaned = Object.fromEntries(
		Object.entries(resolved).filter(([, v]) => v !== undefined && v !== "")
	);
	const parsed = envSchema.safeParse(cleaned);
	if (!parsed.success) {
		// Issue text names the variable and the rule, never the value.
		throw new ConfigError(
			parsed.error.issues.map(
				(i) => `${i.path.join(".") || "env"}: ${i.message}`
			)
		);
	}
	return { config: parsed.data, warnings };
}
