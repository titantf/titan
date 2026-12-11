// The bot's presence service: one Gateway connection that makes the titan.tf
// bot show as online (the green dot) in Discord. Slash commands do not need
// it (Discord POSTs them to the bot in src/index.ts); without it the bot only
// looks offline. It is the only part of the bot that holds the Discord bot
// token. It also answers plain DMs to the bot with a help card listing the
// commands (dm-reply.ts), for which it asks for the DIRECT_MESSAGES intent;
// it reads nothing else from Discord.
//
//   bun run presence      (from apps/discord-bot)
//
// Settings:
//   DISCORD_BOT_TOKEN_FILE  file with the bot token (Docker secret), or
//   DISCORD_BOT_TOKEN       the token itself (local runs). Not both.
//   DISCORD_PRESENCE_TEXT   optional activity line, default "titan.tf"
//   DISCORD_PRESENCE_TYPE   optional: 0 Playing (default), 2 Listening,
//                           3 Watching, 5 Competing
//   DISCORD_DM_HELP         optional: on (default) answers DMs with the help
//                           card; off asks for no intents at all
//   HOST, PORT              health server, default 127.0.0.1:3020
//
// GET /health answers {"connected":true} with 200 while the bot is online,
// {"connected":false} with 503 while it connects or reconnects, and
// {"connected":false,"error":"..."} with 503 after Discord refused the token
// (close code 4004) or the setup (4010 to 4014). After such a refusal the
// service stays up without reconnecting, so a wrong token cannot loop: fix
// the token and restart the container. The token is never logged, printed or
// part of any answer.
import { readFileSync, statSync } from "node:fs";

import { serve } from "bun";

import { createDmHelp } from "./dm-reply";
import type { Activity, GatewayDeps, SocketLike } from "./presence-gateway";
import { GatewayClient, Intent } from "./presence-gateway";

export const DEFAULT_PRESENCE_TEXT = "titan.tf";
export const DEFAULT_HEALTH_HOST = "127.0.0.1";
export const DEFAULT_HEALTH_PORT = 3020;
const ACTIVITY_TYPES = new Set([0, 2, 3, 5]);
const MAX_ACTIVITY_NAME = 128;
const BOT_PREFIX = /^Bot\s+/iu;
/** Three base64url parts joined by dots: the shape of every Discord bot token. */
const TOKEN_SHAPE = /^[\w-]{20,}\.[\w-]{4,}\.[\w-]{20,}$/u;

export interface PresenceEnv {
	DISCORD_BOT_TOKEN?: string;
	DISCORD_BOT_TOKEN_FILE?: string;
	DISCORD_DM_HELP?: string;
	DISCORD_PRESENCE_TEXT?: string;
	DISCORD_PRESENCE_TYPE?: string;
	HOST?: string;
	PORT?: string;
	[name: string]: string | undefined;
}

export interface PresenceConfig {
	activity: Activity;
	/** Answer plain DMs with the help card (needs the DIRECT_MESSAGES intent). */
	dmHelp: boolean;
	host: string;
	port: number;
	token: string;
	/** Non-fatal problems to log at start. Never hold a value. */
	warnings: string[];
}

export interface PresenceIo {
	/** File permission bits, for the secret file check. */
	mode: (path: string) => number;
	readFile: (path: string) => string;
}

const defaultIo: PresenceIo = {
	mode: (path) => statSync(path).mode,
	readFile: (path) => readFileSync(path, "utf8"),
};

function readToken(
	env: PresenceEnv,
	io: PresenceIo,
	warnings: string[]
): { token: string } | { problem: string } {
	const file = env.DISCORD_BOT_TOKEN_FILE?.trim();
	if (file && env.DISCORD_BOT_TOKEN?.trim()) {
		return {
			problem: "Set DISCORD_BOT_TOKEN or DISCORD_BOT_TOKEN_FILE, not both.",
		};
	}
	if (!file) {
		return { token: env.DISCORD_BOT_TOKEN ?? "" };
	}
	let token: string;
	try {
		token = io.readFile(file);
	} catch {
		return { problem: "DISCORD_BOT_TOKEN_FILE cannot be read." };
	}
	// Any group or other bit: other users or services on the host can read it.
	if (io.mode(file) % 0o100 !== 0) {
		warnings.push(
			"DISCORD_BOT_TOKEN_FILE is readable by group or others; chmod it 400 for the service user."
		);
	}
	return { token };
}

/** The service's settings, or why it cannot start. A problem never holds the token. */
export function presenceConfig(
	env: PresenceEnv,
	io: PresenceIo = defaultIo
): { config: PresenceConfig } | { problem: string } {
	const warnings: string[] = [];
	const read = readToken(env, io, warnings);
	if ("problem" in read) {
		return read;
	}
	// A token pasted with its "Bot " prefix still works.
	const token = read.token.trim().replace(BOT_PREFIX, "");
	if (!token) {
		return { problem: "DISCORD_BOT_TOKEN is missing." };
	}
	if (!TOKEN_SHAPE.test(token)) {
		return {
			problem:
				"DISCORD_BOT_TOKEN does not look like a bot token (Developer Portal > Bot > Reset Token).",
		};
	}
	const name =
		env.DISCORD_PRESENCE_TEXT?.trim().slice(0, MAX_ACTIVITY_NAME) ||
		DEFAULT_PRESENCE_TEXT;
	const typeText = env.DISCORD_PRESENCE_TYPE?.trim();
	const type = typeText ? Number(typeText) : 0;
	if (!ACTIVITY_TYPES.has(type)) {
		return {
			problem:
				"DISCORD_PRESENCE_TYPE must be 0, 2, 3 or 5 (Playing, Listening, Watching, Competing).",
		};
	}
	const portText = env.PORT?.trim();
	const port = portText ? Number(portText) : DEFAULT_HEALTH_PORT;
	if (!Number.isInteger(port) || port < 1 || port > 65_535) {
		return { problem: "PORT must be a port number." };
	}
	const host = env.HOST?.trim() || DEFAULT_HEALTH_HOST;
	const dmHelpText = env.DISCORD_DM_HELP?.trim().toLowerCase() || "on";
	if (dmHelpText !== "on" && dmHelpText !== "off") {
		return { problem: "DISCORD_DM_HELP must be on or off." };
	}
	return {
		config: {
			activity: { name, type },
			dmHelp: dmHelpText === "on",
			host,
			port,
			token,
			warnings,
		},
	};
}

export interface HealthState {
	connected: boolean;
	/** Why Discord refused the bot for good, after a fatal close code. */
	error: string | null;
}

/** The health answer: 200 while online, 503 while connecting, reconnecting or refused. */
export function healthResponse(
	request: Request,
	state: () => HealthState
): Response {
	const { pathname } = new URL(request.url);
	if (pathname !== "/health") {
		return new Response("Not found", { status: 404 });
	}
	const { connected, error } = state();
	return Response.json(error ? { connected, error } : { connected }, {
		status: connected ? 200 : 503,
	});
}

function log(line: string): void {
	console.log(`${new Date().toISOString()} ${line}`);
}

function main(): void {
	const result = presenceConfig(process.env);
	if ("problem" in result) {
		log(`presence: cannot start: ${result.problem}`);
		process.exit(1);
	}
	const { config } = result;
	for (const warning of config.warnings) {
		log(`presence: warning: ${warning}`);
	}

	let fatalError: string | null = null;
	const deps: GatewayDeps = {
		clearTimeout: (handle) => clearTimeout(handle),
		createSocket: (url) => new WebSocket(url) as unknown as SocketLike,
		fatal: (code, reason) => {
			// Stay up and unhealthy instead of exiting: a restart loop would only
			// send the refused token again and again.
			fatalError = `Discord closed the gateway with ${code}: ${reason}`;
		},
		log,
		random: Math.random,
		setTimeout: (fn, ms) => setTimeout(fn, ms),
	};
	const dmHelp = config.dmHelp
		? createDmHelp({ log, token: config.token })
		: null;
	const client = new GatewayClient(
		{
			activity: config.activity,
			intents: dmHelp ? Intent.DirectMessages : 0,
			onEvent: dmHelp?.onEvent,
			token: config.token,
		},
		deps
	);

	const server = serve({
		fetch: (request) =>
			healthResponse(request, () => ({
				connected: client.connected,
				error: fatalError,
			})),
		hostname: config.host,
		port: config.port,
	});
	log(
		`presence: health on ${config.host}:${config.port}/health; activity type ${config.activity.type} "${config.activity.name}"; DM help ${config.dmHelp ? "on" : "off"}`
	);

	const shutdown = (signal: string) => {
		log(`presence: ${signal}, going offline`);
		client.stop();
		server.stop(true);
		// A moment for the close frame to leave, so Discord shows the bot
		// offline at once instead of after its session times out.
		setTimeout(() => process.exit(0), 250);
	};
	process.on("SIGTERM", () => shutdown("SIGTERM"));
	process.on("SIGINT", () => shutdown("SIGINT"));

	client.start();
}

if (import.meta.main) {
	main();
}
