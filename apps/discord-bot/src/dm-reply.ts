// Answers a plain message in a DM with the bot with a short help card: the
// bot works through slash commands, and the card lists them. Part of the
// presence service, the only part that holds the bot token and a gateway
// connection (intent DIRECT_MESSAGES; message content is never read, so the
// MESSAGE_CONTENT intent is not needed).
//
// Bots, webhooks and system messages get nothing. Each user gets the card at
// most once per cooldown, and the bot sends at most a few cards a minute in
// total, so a flood of DMs cannot make it spam or hit Discord's limits. The
// token, user ids and channel ids are never logged.
import { COMMAND_DEFINITIONS } from "./definitions";

export const DISCORD_API = "https://discord.com/api/v10";
/** One card per user per 10 minutes. */
export const USER_COOLDOWN_MS = 10 * 60_000;
/** At most this many cards a minute for everyone together. */
export const GLOBAL_PER_MINUTE = 20;
const MAX_TRACKED_USERS = 5000;
const SNOWFLAKE = /^\d{15,22}$/u;
/** A default message (0) or a reply (19); everything else is a system message. */
const USER_MESSAGE_TYPES = new Set([0, 19]);
/** Titan blue (cards/theme.ts). */
const BRAND_COLOR = 0x4b_de_ff;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface DmHelpDeps {
	apiBase?: string;
	fetch?: FetchLike;
	log: (line: string) => void;
	now?: () => number;
	/** Shown in the card's footer, e.g. "titan.tf". */
	siteName?: string;
	token: string;
}

export interface DmHelp {
	/** Gateway dispatch events (GatewayOptions.onEvent). */
	onEvent: (type: string, data: unknown) => void;
	/** Sends still on their way (for tests and shutdown). */
	settled: () => Promise<void>;
}

function field(value: unknown, key: string): unknown {
	return value && typeof value === "object"
		? (value as Record<string, unknown>)[key]
		: undefined;
}

const snowflake = (value: unknown): string | null =>
	typeof value === "string" && SNOWFLAKE.test(value) ? value : null;

/** The help card. `ids` maps command names to their ids for clickable mentions. */
export function helpCard(ids: ReadonlyMap<string, string>, siteName: string) {
	const lines = COMMAND_DEFINITIONS.map((c) => {
		const id = ids.get(c.name);
		const mention = id ? `</${c.name}:${id}>` : `/${c.name}`;
		return `${mention} · ${c.description}`;
	});
	return {
		allowed_mentions: { parse: [] },
		embeds: [
			{
				color: BRAND_COLOR,
				description: [
					"I work with slash commands, not messages. Type `/` here and pick one:",
					"",
					...lines,
				].join("\n"),
				footer: { text: siteName },
				title: "Hi! Here is what I can do",
			},
		],
	};
}

export function createDmHelp(deps: DmHelpDeps): DmHelp {
	const apiBase = deps.apiBase ?? DISCORD_API;
	const fetchImpl: FetchLike = deps.fetch ?? fetch;
	const now = deps.now ?? Date.now;
	const siteName = deps.siteName ?? "titan.tf";
	const auth = { Authorization: `Bot ${deps.token}` };
	/** User id -> when the user last got the card. */
	const lastSent = new Map<string, number>();
	/** When each card of the last minute went out. */
	let recent: number[] = [];
	let selfId: string | null = null;
	let commandIds: ReadonlyMap<string, string> = new Map();
	const inFlight = new Set<Promise<void>>();

	function track(job: Promise<void>) {
		inFlight.add(job);
		job.finally(() => inFlight.delete(job));
	}

	/** Command ids, so the card's commands can be clicked. Best effort. */
	async function loadCommandIds(appId: string) {
		try {
			const res = await fetchImpl(`${apiBase}/applications/${appId}/commands`, {
				headers: auth,
				signal: AbortSignal.timeout(10_000),
			});
			if (!res.ok) {
				await res.body?.cancel();
				deps.log(`presence: could not read the command ids (${res.status})`);
				return;
			}
			const list: unknown = await res.json();
			const ids = new Map<string, string>();
			for (const c of Array.isArray(list) ? list : []) {
				const name = field(c, "name");
				const id = snowflake(field(c, "id"));
				if (typeof name === "string" && id) {
					ids.set(name, id);
				}
			}
			commandIds = ids;
		} catch {
			deps.log("presence: could not read the command ids");
		}
	}

	/** True when this user may get a card now; records the send. */
	function allow(userId: string): boolean {
		const t = now();
		const last = lastSent.get(userId);
		if (last !== undefined && t - last < USER_COOLDOWN_MS) {
			return false;
		}
		recent = recent.filter((at) => t - at < 60_000);
		if (recent.length >= GLOBAL_PER_MINUTE) {
			return false;
		}
		recent.push(t);
		lastSent.delete(userId);
		lastSent.set(userId, t);
		// Oldest first: a user forgotten early only gets a card a bit sooner.
		while (lastSent.size > MAX_TRACKED_USERS) {
			const oldest = lastSent.keys().next().value;
			if (oldest === undefined) {
				break;
			}
			lastSent.delete(oldest);
		}
		return true;
	}

	async function send(channelId: string) {
		try {
			const res = await fetchImpl(`${apiBase}/channels/${channelId}/messages`, {
				body: JSON.stringify(helpCard(commandIds, siteName)),
				headers: { ...auth, "Content-Type": "application/json" },
				method: "POST",
				signal: AbortSignal.timeout(10_000),
			});
			await res.body?.cancel();
			deps.log(
				res.ok
					? "presence: sent the DM help card"
					: `presence: DM help card refused (${res.status})`
			);
		} catch {
			deps.log("presence: DM help card not sent");
		}
	}

	function onMessage(data: unknown) {
		// A DM has no guild_id; server messages never get here without the
		// GUILD_MESSAGES intent, but are skipped anyway.
		if (field(data, "guild_id") || field(data, "webhook_id")) {
			return;
		}
		const author = field(data, "author");
		const authorId = snowflake(field(author, "id"));
		const type = field(data, "type");
		if (
			!authorId ||
			authorId === selfId ||
			field(author, "bot") === true ||
			field(author, "system") === true ||
			!(typeof type === "number" && USER_MESSAGE_TYPES.has(type))
		) {
			return;
		}
		const channelId = snowflake(field(data, "channel_id"));
		if (channelId && allow(authorId)) {
			track(send(channelId));
		}
	}

	return {
		onEvent(type, data) {
			if (type === "READY") {
				selfId = snowflake(field(field(data, "user"), "id"));
				const appId = snowflake(field(field(data, "application"), "id"));
				if (appId) {
					track(loadCommandIds(appId));
				}
			} else if (type === "MESSAGE_CREATE") {
				onMessage(data);
			}
		},
		async settled() {
			await Promise.allSettled([...inFlight]);
		},
	};
}
