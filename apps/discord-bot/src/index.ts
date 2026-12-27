// Hype Discord bot: slash commands over HTTP interactions.
//
// Discord POSTs each command to /interactions; there is no gateway connection
// and the running bot holds no Discord bot token. Data comes from the hype
// API (/api/discord/bot/*) with BOT_API_TOKEN. Image cards are drawn here and
// sent through the interaction webhook (cards/deliver.ts). See README.md.
import { serve, sleep } from "bun";

import { httpBackend } from "./backend";
import { createCardDelivery } from "./cards/deliver";
import { createCardRenderer } from "./cards/render";
import { createCommands } from "./commands";
import { ConfigError, loadConfig } from "./config";
import { commandContext } from "./context";
import { createHandler, type Log, MAX_BODY_BYTES } from "./server";
import { createTicketForms, TICKET_TIMEOUT_MS } from "./tickets/handler";

const log: Log = (level, msg, fields = {}) => {
	const line = JSON.stringify({
		level,
		msg,
		service: "discord-bot",
		time: new Date().toISOString(),
		...fields,
	});
	if (level === "error") {
		console.error(line);
	} else {
		console.log(line);
	}
};

function main() {
	let loaded: ReturnType<typeof loadConfig>;
	try {
		loaded = loadConfig();
	} catch (error) {
		if (error instanceof ConfigError) {
			// Issues name variables and rules, never values.
			log("error", "invalid configuration", { issues: error.issues });
			process.exit(78);
		}
		throw error;
	}
	const { config, warnings } = loaded;
	for (const warning of warnings) {
		log("warn", warning);
	}

	const backendWithin = (timeoutMs: number) =>
		httpBackend({
			baseUrl: config.BACKEND_URL,
			timeoutMs,
			token: config.BOT_API_TOKEN,
		});
	const deps = {
		backend: backendWithin(config.BACKEND_TIMEOUT_MS),
		color: Number.parseInt(config.EMBED_COLOR.slice(1), 16),
		siteName: config.SITE_NAME,
		siteUrl: config.SITE_URL,
	};
	const commands = createCommands(deps);
	const cards =
		config.IMAGE_CARDS === "on"
			? createCardDelivery({
					log,
					renderer: createCardRenderer({ siteUrl: config.SITE_URL }),
				})
			: null;
	const tickets = createTicketForms({
		backend: backendWithin(TICKET_TIMEOUT_MS),
		context: commandContext(deps),
		log,
	});
	const handle = tickets.wrap(cards ? cards.wrap(commands) : commands);

	const server = serve({
		fetch: createHandler({
			handle,
			log,
			publicKeyHex: config.DISCORD_PUBLIC_KEY,
		}),
		hostname: config.HOST,
		maxRequestBodySize: MAX_BODY_BYTES,
		port: config.PORT,
	});
	log("info", "listening", {
		backend: config.BACKEND_URL,
		cards: config.IMAGE_CARDS,
		host: server.hostname,
		port: server.port,
	});

	let stopping = false;
	const stop = (signal: string) => {
		if (stopping) {
			return;
		}
		stopping = true;
		log("info", "stopping", { signal });
		// Let in-flight interactions finish (Discord gives each one 3 s), then
		// the cards and tickets still on their way (at most 6 s).
		Promise.race([server.stop(), sleep(3000)])
			.then(() => Promise.all([cards?.drain(), tickets.drain()]))
			.finally(() => process.exit(0));
	};
	process.on("SIGTERM", () => stop("SIGTERM"));
	process.on("SIGINT", () => stop("SIGINT"));
}

main();
