// Tickets from Steam chat. A friend of the bot writes "!bug <text>" or
// "!ticket <text>"; the backend opens the ticket for the website account of
// that Steam account (POST /api/tradebot/chat/tickets), and what staff answer
// on the website comes back here as a chat message.
//
// Off unless STEAM_CHAT_TICKETS=on: until then the bot leaves its chat alone.
// It signs its requests with the token and key the bot already has. Trades are
// never touched: nothing here can accept, decline or send one, and a failure
// here only ever costs a chat message. What people write is never logged.
import type { Logger } from "pino";
import { z } from "zod";

import type { BotConfig } from "./config";
import { signedHeaders } from "./signing";
import type { SteamBot } from "./steam";

const PREFIX = "/api/tradebot/chat";
const TIMEOUT_MS = 15_000;
/** How often staff answers are fetched. */
const POLL_MS = 15_000;
/** One friend's commands closer together than this are not carried out. */
const COOLDOWN_MS = 3000;
const MAX_TRACKED = 1000;
/** The backend takes this much of a ticket's text. */
const MAX_MESSAGE = 8000;
const COMMAND = /^\s*!(bug|ticket)(?:\s+([\s\S]*))?$/i;
/** Waits before the second and third try of one ticket (same key, #804). */
export const TICKET_RETRY_MS = [2000, 5000] as const;

/** A backend answer that was not 2xx; `status` 0 means no answer at all. */
class ChatBackendError extends Error {
	readonly status: number;
	constructor(status: number) {
		super(`backend answered ${status}`);
		this.name = "ChatBackendError";
		this.status = status;
	}
}

/**
 * Worth another try with the same key: no answer (timeout, connection lost),
 * still running (409), busy (429) or down (5xx).
 */
const retryable = (error: unknown): boolean =>
	!(error instanceof ChatBackendError) ||
	error.status === 409 ||
	error.status === 429 ||
	error.status >= 500;

const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

const ticketAnswer = z.object({
	status: z.enum(["opened", "banned", "not_linked", "rate_limited"]),
	ticket: z.object({ number: z.number(), url: z.string() }).nullable(),
});
const relayList = z.object({
	relays: z.array(
		z.object({ id: z.string(), target: z.string(), text: z.string() })
	),
});
const relayReport = z.object({ recorded: z.boolean() });

type Kind = "bug" | "ticket";

const USAGE: Record<Kind, string> = {
	bug: "Write what went wrong after the command, for example: !bug The map did not load after the round ended.",
	ticket:
		"Write your question after the command, for example: !ticket My item is missing from my backpack.",
};

const TOO_FAST =
	"That was too fast, so this message was not sent. Wait a few seconds and send it again.";

export interface TicketsChatDeps {
	config: Pick<BotConfig, "BACKEND_URL" | "BOT_API_TOKEN" | "BOT_HMAC_SECRET">;
	env?: Record<string, string | undefined>;
	fetch?: typeof fetch;
	logger: Logger;
	steam: Pick<
		SteamBot,
		"isStopped" | "onFriendMessage" | "sendFriendMessage" | "status"
	>;
	/** Pause between tries (tests pass one that does not wait). */
	wait?: (ms: number) => Promise<void>;
}

/** The command in a chat message, or null when it is just chat. */
export function parseCommand(
	text: string
): { kind: Kind; message: string } | null {
	const found = COMMAND.exec(text);
	return found
		? {
				kind: found[1]?.toLowerCase() === "bug" ? "bug" : "ticket",
				message: (found[2] ?? "").trim().slice(0, MAX_MESSAGE),
			}
		: null;
}

/**
 * One round of passing staff answers on: fetch the waiting ones, send each,
 * report each. An answer that is out but could not be reported comes back from
 * the backend; it is then only reported, not sent again.
 */
export function answerRounds(deps: {
	claim: () => Promise<z.infer<typeof relayList>["relays"]>;
	logger: Logger;
	report: (id: string, sent: boolean) => Promise<unknown>;
	steam: Pick<SteamBot, "sendFriendMessage" | "status">;
}): () => Promise<void> {
	const { claim, logger, report, steam } = deps;
	/** Sent, but the backend does not know it yet. */
	const unreported = new Set<string>();
	return async () => {
		for (const { id, target, text } of await claim()) {
			if (!steam.status.loggedOn) {
				return; // The rest stays with the backend until Steam is back.
			}
			try {
				const sent =
					unreported.has(id) ||
					// One after the other: Steam slows an account down that sends fast.
					// biome-ignore lint/performance/noAwaitInLoops: see above
					(await steam.sendFriendMessage(target, text));
				if (sent) {
					unreported.add(id);
				}
				await report(id, sent);
				unreported.delete(id);
			} catch (err) {
				// Not reported: the backend hands it out again in a minute.
				logger.warn({ err }, "staff answer not passed on");
			}
			const oldest = unreported.values().next().value;
			if (unreported.size > MAX_TRACKED && oldest !== undefined) {
				unreported.delete(oldest);
			}
		}
	};
}

export function startTicketsChat(deps: TicketsChatDeps): void {
	const { config, logger, steam } = deps;
	if ((deps.env ?? process.env).STEAM_CHAT_TICKETS?.trim() !== "on") {
		logger.info("tickets from Steam chat are off");
		return;
	}
	const { BACKEND_URL, BOT_API_TOKEN, BOT_HMAC_SECRET } = config;
	const doFetch = deps.fetch ?? fetch;
	const backend = new URL(BACKEND_URL);
	/** Each friend's last command, and whether they were told to wait since. */
	const lastCommand = new Map<string, { at: number; told: boolean }>();

	const wait = deps.wait ?? sleep;

	async function post<T>(
		path: string,
		payload: unknown,
		schema: z.ZodType<T>,
		idempotencyKey?: string
	): Promise<T> {
		const url = new URL(`${PREFIX}${path}`, backend.origin);
		const body = JSON.stringify(payload);
		const res = await doFetch(url, {
			body,
			headers: {
				...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
				...signedHeaders({
					body,
					hmacSecret: BOT_HMAC_SECRET,
					method: "POST",
					now: Date.now(),
					path: url.pathname,
					token: BOT_API_TOKEN,
				}),
				accept: "application/json",
				"content-type": "application/json",
			},
			method: "POST",
			redirect: "error",
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		if (!res.ok) {
			await res.body?.cancel();
			throw new ChatBackendError(res.status);
		}
		return schema.parse(await res.json());
	}

	/**
	 * Open one ticket. A timeout or a busy backend is tried again with the
	 * same key and a fresh signature: the backend opens it once and answers
	 * every try with the first ticket.
	 */
	function openTicket(payload: {
		kind: Kind;
		message: string;
		steamId: string;
	}): Promise<z.infer<typeof ticketAnswer>> {
		const key = crypto.randomUUID();
		const attempt = async (
			tried: number
		): Promise<z.infer<typeof ticketAnswer>> => {
			try {
				return await post("/tickets", payload, ticketAnswer, key);
			} catch (error) {
				const delay = TICKET_RETRY_MS[tried];
				if (delay === undefined || !retryable(error)) {
					throw error;
				}
				await wait(delay);
				return attempt(tried + 1);
			}
		};
		return attempt(0);
	}

	/**
	 * "go" when this friend's last command is long enough ago; records this one.
	 * Sooner, they are told once to wait: more gets no answer, so nobody can
	 * make the bot flood the chat.
	 */
	function pace(steamId: string): "go" | "ignore" | "tell" {
		const now = Date.now();
		const last = lastCommand.get(steamId);
		if (last && now - last.at < COOLDOWN_MS) {
			const { told } = last;
			last.told = true;
			return told ? "ignore" : "tell";
		}
		lastCommand.delete(steamId);
		lastCommand.set(steamId, { at: now, told: false });
		const oldest = lastCommand.keys().next().value;
		if (lastCommand.size > MAX_TRACKED && oldest !== undefined) {
			lastCommand.delete(oldest);
		}
		return "go";
	}

	async function answer(
		steamId: string,
		{ kind, message }: { kind: Kind; message: string }
	): Promise<string> {
		if (!message) {
			return USAGE[kind];
		}
		const { status, ticket } = await openTicket({ kind, message, steamId });
		logger.info({ kind, status }, "ticket from Steam chat");
		if (status === "opened" && ticket) {
			return `Thanks! ${kind === "bug" ? "Bug report" : "Ticket"} #${ticket.number} is open. Staff answers arrive here in chat, and you can follow it at ${ticket.url}`;
		}
		if (status === "banned") {
			return `Your account is banned, so nothing was sent. You can see the ban and appeal it at ${backend.origin}/banned`;
		}
		return status === "rate_limited"
			? "You opened several tickets in a short time. Try again in ten minutes."
			: `Sign in with Steam at ${backend.origin} once, then send this again. Tickets need an account on the site.`;
	}

	steam.onFriendMessage(async (steamId, text) => {
		const command = parseCommand(text);
		const turn = command ? pace(steamId) : "ignore";
		if (!command || turn === "ignore") {
			return;
		}
		let reply: string;
		try {
			reply = turn === "tell" ? TOO_FAST : await answer(steamId, command);
		} catch (err) {
			logger.warn({ err }, "ticket from Steam chat failed");
			// After a timeout the ticket may be open after all: say so.
			reply = `Something went wrong. Check your tickets at ${backend.origin}/tickets before you send it again.`;
		}
		try {
			await steam.sendFriendMessage(steamId, reply);
		} catch (err) {
			logger.warn({ err }, "could not answer in Steam chat");
		}
	});

	const passOn = answerRounds({
		claim: async () => (await post("/relays/claim", {}, relayList)).relays,
		logger,
		report: (id, sent) => post(`/relays/${id}`, { sent }, relayReport),
		steam,
	});

	async function poll(): Promise<void> {
		if (steam.isStopped()) {
			return;
		}
		if (steam.status.loggedOn) {
			await passOn().catch((err: unknown) => {
				logger.warn({ err }, "could not fetch staff answers");
			});
		}
		setTimeout(poll, POLL_MS).unref();
	}
	setTimeout(poll, POLL_MS).unref();
	logger.info("tickets from Steam chat are on");
}
