// Global chat in a Discord channel, both ways (titantf/titan#194), as part of
// the presence service:
//
//   DISCORD_CHAT_CHANNEL   the channel's id; off when unset. Needs the backend
//                          settings and the Message Content intent (Developer
//                          Portal > Bot). The bot needs View Channel, Send
//                          Messages and Read Message History there.
//
// - Out: the API hands over each line of global chat as safe text; lines that
//   came together go out as one message. It pings nobody and makes no sound.
// - In: a message a person writes in the channel goes to the API, which shows
//   it in game and on the website. Bots, webhooks and system messages are left
//   out, so the bot never reads its own messages back. A message deleted in
//   Discord is taken out of global chat too.
// - A restart loses no line under two minutes old (titantf/titan#3493). The API
//   keeps the last cursor the bot sent, which stands for lines it has posted,
//   and goes on from there when a call has none. In the other direction the bot
//   reads the channel's newest messages at each new session; the API knows the
//   ones it has.
//
// Who may write, gags, bans and limits are the API's to decide
// (apps/server/src/services/chat/discord-bridge.ts). Ids, names and texts are
// never logged.
import { BackendError, type BackendPost, backendPost } from "./backend-post";
import { createDiscordQueue, type DiscordSend } from "./discord-queue";
import type { RelayConfig } from "./dm-relay";
import { field, snowflake, USER_MESSAGE_TYPES } from "./dm-reply";
import { createdAt } from "./guild-logs";
import { Intent } from "./intents";
import { cleanText, NAME_MAX } from "./text";

/** Discord's limit for one message. */
const MESSAGE_MAX = 2000;
/** What one line may have in the game and on the website. */
const LINE_MAX = 500;
/** Suppress embeds (4) and notifications (4096). */
const QUIET_FLAGS = 4100;
/** The API holds a listen call for up to 8 seconds, and may be busy after it. */
const LISTEN_TIMEOUT_MS = 20_000;
/** Between two calls that brought lines: a burst becomes one message. */
const GAP_MS = 1000;
const RETRY_MS = 5000;
const MAX_RETRY_MS = 60_000;
/** Waits between the tries to post one message while Discord does not answer. */
const POST_WAITS_MS = [
	1000, 2000, 4000, 8000, 16_000, 30_000, 30_000, 30_000,
] as const;
/** Tries at most once the bot stops: the next start posts what is left. */
const CLOSING_TRIES = 3;
/**
 * Waits between the tries to hand something to the API, about a minute in all
 * (titantf/titan#5283). It takes messages up to two minutes old.
 */
const HAND_WAITS_MS = [1000, 4000, 10_000, 15_000, 30_000] as const;
/** Line ids kept to drop a line the API hands over twice. */
const MAX_KNOWN = 500;
/** Messages read at a new session, and how old they may be (the API's limit). */
const MISSED_LIMIT = 50;
const MISSED_MS = 2 * 60_000;
/** Messages waiting for the API before new ones are dropped. */
const MAX_WAITING = 50;
/** Messages one delete call may name (the API's limit). */
const MAX_DELETES = 100;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ChatBridgeDeps {
	backend: RelayConfig;
	botToken: string;
	channelId: string;
	fetch?: FetchLike;
	log: (line: string) => void;
	/** Discord calls; default: the shared queue. */
	send?: DiscordSend;
	sleep?: (ms: number) => Promise<unknown>;
}

export interface ChatBridge {
	/**
	 * The end of the bridge: finishes what it has in hand and tells the API how
	 * far it came. Never throws.
	 */
	drain: () => Promise<void>;
	intents: readonly number[];
	/** Gateway dispatch events (GatewayOptions.onEvent). */
	onEvent: (type: string, data: unknown) => void;
	onIntentsRefused: (dropped: readonly number[]) => void;
	/** One listen call and what it brings (for tests); false when it failed. */
	pass: () => Promise<boolean>;
	/** Resolves when every message seen so far is handed in (for tests). */
	settled: () => Promise<void>;
	start: () => void;
}

/** The channel's id, null when the bridge is off, or why it cannot run. */
export function chatConfig(
	env: Record<string, string | undefined>
): { channelId: string | null } | { problem: string } {
	const text = env.DISCORD_CHAT_CHANNEL?.trim() ?? "";
	if (!text) {
		return { channelId: null };
	}
	const channelId = snowflake(text);
	return channelId
		? { channelId }
		: { problem: "DISCORD_CHAT_CHANNEL must be the channel's id." };
}

const listOf = (value: unknown): unknown[] =>
	Array.isArray(value) ? value : [];

const textOf = (value: unknown): string =>
	typeof value === "string" ? value : "";

/** The name a member goes by in the server: nickname, display name, username. */
const nameOf = (user: unknown, member: unknown): string => {
	const names = [
		field(member, "nick"),
		field(user, "global_name"),
		field(user, "username"),
	];
	return cleanText(names.map(textOf).find(Boolean) ?? "", NAME_MAX);
};

const USER_RE = /<@!?(\d{15,22})>/g;
const ROLE_RE = /<@&\d{15,22}>/g;
const CHANNEL_RE = /<#\d{15,22}>/g;
const EMOJI_RE = /<a?:(\w{1,40}):\d{15,22}>/g;
const TIME_RE = /<t:-?\d+(?::[a-z])?>/gi;

/** What stands for the files of a message: "[image]" or "[file]". */
const filesOf = (data: unknown): string[] => [
	...listOf(field(data, "attachments")).map((file) =>
		textOf(field(file, "content_type")).startsWith("image/")
			? "[image]"
			: "[file]"
	),
	...listOf(field(data, "sticker_items")).map(() => "[sticker]"),
];

/** A Discord message as one plain line: names instead of ids, no files. */
export function plainMessage(data: unknown): string {
	const names = new Map<string, string>();
	for (const user of listOf(field(data, "mentions"))) {
		names.set(textOf(field(user, "id")), nameOf(user, field(user, "member")));
	}
	const text = textOf(field(data, "content"))
		.replace(USER_RE, (_, id: string) => `@${names.get(id) || "member"}`)
		.replace(ROLE_RE, "@role")
		.replace(CHANNEL_RE, "#channel")
		.replace(EMOJI_RE, ":$1:")
		.replace(TIME_RE, "");
	return cleanText([text, ...filesOf(data)].join(" "), LINE_MAX);
}

interface Line {
	id: string;
	line: string;
}

const linesOf = (answer: unknown): Line[] =>
	listOf(field(answer, "lines")).flatMap((item) => {
		const id = textOf(field(item, "id"));
		const line = textOf(field(item, "line"));
		return id && line ? [{ id, line: line.slice(0, MESSAGE_MAX) }] : [];
	});

/** The lines as few messages as fit; `id` is the first line's. */
export function messagesOf(lines: readonly Line[]): Line[] {
	const messages: Line[] = [];
	for (const { id, line } of lines) {
		const last = messages.at(-1);
		if (last && last.line.length + 1 + line.length <= MESSAGE_MAX) {
			last.line += `\n${line}`;
		} else {
			messages.push({ id, line });
		}
	}
	return messages;
}

/** The lines of `text` that the message Discord answered with does not have. */
const restOf = (text: string, answer: unknown): string => {
	const had = textOf(field(answer, "content"));
	return had && text.startsWith(`${had}\n`) ? text.slice(had.length + 1) : "";
};

export function createChatBridge(deps: ChatBridgeDeps): ChatBridge {
	const { channelId, log } = deps;
	const call: BackendPost = backendPost(deps.backend, deps.fetch ?? fetch);
	const listen = backendPost(
		deps.backend,
		deps.fetch ?? fetch,
		LISTEN_TIMEOUT_MS
	);
	const send =
		deps.send ??
		createDiscordQueue({ fetch: deps.fetch, log, token: deps.botToken });
	const sleep =
		deps.sleep ??
		((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
	/** Newest last. */
	const known = new Set<string>();
	/** The last problem of each part, so one that stays is one log line. */
	const problems = new Map<string, string>();
	let cursor: string | undefined;
	let running = false;
	/** The listen call under way, with the posts of its lines. */
	let passing: Promise<unknown> = Promise.resolve();
	const closing = new AbortController();
	let waiting = 0;
	let inbound: Promise<void> = Promise.resolve();
	/** The newest messages being read, at a new session. */
	let missed: Promise<void> = Promise.resolve();
	/** Discord messages handed in, newest last. */
	const handed = new Set<string>();

	function note(part: string, problem: string): void {
		if (problems.get(part) === problem) {
			return;
		}
		const before = problems.get(part);
		problems.set(part, problem);
		if (problem) {
			log(`presence: warning: global chat: ${part}: ${problem}`);
		} else if (before) {
			log(`presence: global chat: ${part}: works again`);
		}
	}

	const problemOf = (error: unknown): string =>
		error instanceof Error ? error.message : "failed";

	/** Adds an id; false when it was there. */
	function remember(ids: Set<string>, id: string): boolean {
		if (ids.has(id)) {
			return false;
		}
		ids.add(id);
		const [oldest] = ids;
		if (ids.size > MAX_KNOWN && oldest) {
			ids.delete(oldest);
		}
		return true;
	}

	/** The lines not posted before; they count as posted from now on. */
	const fresh = (lines: Line[]): Line[] =>
		lines.filter(({ id }) => remember(known, id));

	/** Settles once the bot stops. */
	const stopped = new Promise<void>((resolve) => {
		closing.signal.addEventListener("abort", () => resolve(), { once: true });
	});

	/** Posts what is left of a message, if anything; else answers `done`. */
	const postRest = (rest: Line, part: number, done: boolean) =>
		rest.line ? post(rest, part) : done;

	/** Posts one message. False when the bot stops before Discord takes it. */
	async function post({ id, line }: Line, part = 0): Promise<boolean> {
		for (let attempt = 1; ; attempt += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one try after the other
			const { json, status } = await send({
				body: {
					allowed_mentions: { parse: [] },
					content: line,
					// The same message sent twice (an answer got lost) is posted once.
					enforce_nonce: true,
					flags: QUIET_FLAGS,
					nonce: `${id}${part || ""}`,
				},
				method: "POST",
				path: `/channels/${channelId}/messages`,
			});
			const lost = status === 0 || status >= 500;
			const wait = POST_WAITS_MS[attempt - 1];
			const stopping = closing.signal.aborted;
			if (
				!lost ||
				wait === undefined ||
				(stopping && attempt >= CLOSING_TRIES)
			) {
				const ok = status >= 200 && status < 300;
				note("posting in Discord", ok ? "" : `Discord answered ${status}`);
				// A message from before a restart comes back without newer lines.
				const done = !(lost && stopping);
				return postRest({ id, line: restOf(line, json) }, part + 1, done);
			}
			await (stopping ? sleep(GAP_MS) : Promise.race([sleep(wait), stopped]));
		}
	}

	async function pass(): Promise<boolean> {
		let answer: unknown;
		try {
			answer = await listen(
				"/chat/listen",
				cursor ? { cursor } : {},
				closing.signal
			);
		} catch (error) {
			if (!closing.signal.aborted) {
				note("reading global chat", problemOf(error));
			}
			return false;
		}
		note("reading global chat", "");
		cursor = textOf(field(answer, "cursor")) || undefined;
		for (const message of messagesOf(fresh(linesOf(answer)))) {
			// biome-ignore lint/performance/noAwaitInLoops: lines stay in order
			if (!(await post(message))) {
				// The API still has the place before these lines, and the next
				// start goes on from there: this one must not be saved.
				cursor = undefined;
				break;
			}
		}
		return true;
	}

	async function run(): Promise<void> {
		let wait = RETRY_MS;
		while (running) {
			const next = pass();
			passing = next;
			// biome-ignore lint/performance/noAwaitInLoops: one call at a time
			const ok = await next;
			await sleep(ok ? GAP_MS : wait);
			wait = ok ? RETRY_MS : Math.min(wait * 2, MAX_RETRY_MS);
		}
	}

	/** One call, again when the API is away. Twice is safe: ids name the lines. */
	async function handIn(path: string, body: unknown): Promise<void> {
		for (let attempt = 1; ; attempt += 1) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one try after the other
				await call(path, body);
				return;
			} catch (error) {
				const wait = HAND_WAITS_MS[attempt - 1];
				const refused = error instanceof BackendError && error.status < 500;
				const stopping = closing.signal.aborted;
				if (
					refused ||
					wait === undefined ||
					(stopping && attempt >= CLOSING_TRIES)
				) {
					throw error;
				}
				await (stopping ? sleep(GAP_MS) : Promise.race([sleep(wait), stopped]));
			}
		}
	}

	/** Hands something in, one after the other, in Discord's order. */
	function hand(path: string, body: unknown): void {
		if (waiting >= MAX_WAITING) {
			note("sending to global chat", "too many messages at once");
			return;
		}
		waiting += 1;
		inbound = inbound
			.then(() => handIn(path, body))
			.then(
				() => note("sending to global chat", ""),
				(error: unknown) => note("sending to global chat", problemOf(error))
			)
			.finally(() => {
				waiting -= 1;
			});
	}

	function onMessage(data: unknown): void {
		const author = field(data, "author");
		const discordId = snowflake(field(author, "id"));
		const messageId = snowflake(field(data, "id"));
		if (
			!(discordId && messageId) ||
			field(author, "bot") === true ||
			field(author, "system") === true ||
			field(data, "webhook_id") ||
			!USER_MESSAGE_TYPES.has(field(data, "type") as number)
		) {
			return;
		}
		const text = plainMessage(data);
		if (text && remember(handed, messageId)) {
			const name = nameOf(author, field(data, "member"));
			const username = cleanText(textOf(field(author, "username")), NAME_MAX);
			hand("/chat/post", { discordId, messageId, name, text, username });
		}
	}

	/**
	 * What people wrote while no session was open. These carry no nickname, so
	 * they show under the display name.
	 */
	async function readMissed(attempt = 0): Promise<void> {
		const { json, status } = await send({
			method: "GET",
			path: `/channels/${channelId}/messages?limit=${MISSED_LIMIT}`,
		});
		const wait = HAND_WAITS_MS[attempt];
		const lost = status === 0 || status >= 500;
		if (lost && wait && !closing.signal.aborted) {
			await Promise.race([sleep(wait), stopped]);
			return readMissed(attempt + 1);
		}
		const ok = status >= 200 && status < 300;
		note("reading the channel", ok ? "" : `Discord answered ${status}`);
		const since = Date.now() - MISSED_MS;
		// Discord answers newest first.
		for (const message of listOf(ok ? json : null).reverse()) {
			const id = snowflake(field(message, "id"));
			if (id && createdAt(id) * 1000 > since) {
				onMessage(message);
			}
		}
	}

	async function settled(): Promise<void> {
		await missed;
		await inbound;
	}

	/** The API hears that the last lines are posted, when they are. */
	async function endOutbound(): Promise<void> {
		await passing;
		if (!cursor) {
			return;
		}
		try {
			await call("/chat/listen", { cursor, done: true });
		} catch (error) {
			note("saving the place in global chat", problemOf(error));
		}
	}

	function onDelete(ids: readonly unknown[]): void {
		const messageIds = ids
			.map(snowflake)
			.filter((id): id is string => id !== null)
			.slice(0, MAX_DELETES);
		if (messageIds.length > 0) {
			hand("/chat/delete", { messageIds });
		}
	}

	return {
		async drain() {
			running = false;
			closing.abort();
			await Promise.all([endOutbound(), settled()]);
		},
		intents: [Intent.GuildMessages, Intent.MessageContent],
		onEvent: (type, data) => {
			if (type === "READY") {
				missed = readMissed().catch(() =>
					note("reading the channel", "failed")
				);
				return;
			}
			if (field(data, "channel_id") !== channelId) {
				return;
			}
			if (type === "MESSAGE_CREATE") {
				onMessage(data);
			} else if (type === "MESSAGE_DELETE") {
				onDelete([field(data, "id")]);
			} else if (type === "MESSAGE_DELETE_BULK") {
				onDelete(listOf(field(data, "ids")));
			}
		},
		onIntentsRefused: (dropped) => {
			if (dropped.includes(Intent.MessageContent)) {
				note(
					"sending to global chat",
					"off, the Message Content intent is not switched on"
				);
			}
		},
		pass,
		settled,
		start: () => {
			if (!running) {
				running = true;
				run().catch(() => log("presence: warning: global chat stopped"));
			}
		},
	};
}
