// Staff logs for the community server, posted by the presence service with the
// bot token (they replace Carl-bot's logs and the 42 bot):
//
//   member log      joins and leaves (GUILD_MEMBERS, privileged)
//   message log     edits and deletes with the text before and after, from a
//                   bounded in-memory cache of recent messages (GUILD_MESSAGES
//                   and MESSAGE_CONTENT, privileged)
//   moderation log  bans, unbans, kicks and timeouts from the audit log: who,
//                   whom, why (GUILD_MODERATION; the bot needs View Audit Log)
//
// Settings and intents are in guild-features.ts. The posts name members (a
// mention and their id, for staff); the service's own log lines never hold a
// user id or any message text.
import type { DiscordSend } from "./discord-queue";
import { field, snowflake } from "./dm-reply";
import { changedPart, fieldPieces, TEXT_MAX } from "./log-text";

/** Messages kept for the message log; the oldest go first. */
export const MAX_CACHED = 5000;
/** Characters kept of all of them together: whole texts, in bounded memory. */
export const MAX_CACHED_TEXT = MAX_CACHED * TEXT_MAX;
const DESCRIPTION_MAX = 4000;
const MARKDOWN = /[\\*_~`|>#[\]()<@:-]/g;
const WHITESPACE = /\s+/g;
const DISCORD_EPOCH = 1_420_070_400_000n;
const TIMESTAMP_SHIFT = 4_194_304n;

export const Color = {
	ban: 0xed_42_45,
	delete: 0xed_42_45,
	edit: 0x4b_de_ff,
	join: 0x57_f2_87,
	kick: 0xe6_7e_22,
	leave: 0x99_aa_b5,
	timeout: 0xfe_e7_5c,
	unban: 0x57_f2_87,
} as const;

export interface Embed {
	color?: number;
	description?: string;
	fields?: { inline?: boolean; name: string; value: string }[];
	footer?: { text: string };
	image?: { url: string };
	thumbnail?: { url: string };
	timestamp?: string;
	title?: string;
}

/** Text cut to `max` characters, with an ellipsis when it was longer. */
export const clip = (text: string, max: number): string =>
	text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** A name shown as plain text: no markdown, no mentions. */
export const plain = (text: string, max = 100): string =>
	clip(text.replace(WHITESPACE, " ").trim(), max).replace(
		MARKDOWN,
		(c) => `\\${c}`
	);

/** When a Discord id was made, as Unix seconds. */
export const createdAt = (id: string): number =>
	Number((BigInt(id) / TIMESTAMP_SHIFT + DISCORD_EPOCH) / 1000n);

export const userName = (user: unknown): string => {
	const name = field(user, "global_name") ?? field(user, "username");
	return typeof name === "string" && name.trim() ? plain(name) : "Unknown";
};

export const jumpLink = (guild: string, channel: string, message: string) =>
	`https://discord.com/channels/${guild}/${channel}/${message}`;

/**
 * Posts embeds to a channel, mentioning nobody. Tries again when Discord does
 * not answer; the nonce keeps a post whose answer got lost from showing twice.
 * Logs one line per new problem.
 */
export function createPoster(
	send: DiscordSend,
	log: (line: string) => void,
	sleep = (ms: number): Promise<unknown> =>
		new Promise((resolve) => setTimeout(resolve, ms))
) {
	const problems = new Map<string, number>();
	async function deliver(path: string, body: object) {
		for (const wait of POST_WAITS_MS) {
			// biome-ignore lint/performance/noAwaitInLoops: one try after the other
			const answer = await send({ body, method: "POST", path });
			if (answer.status !== 0 && answer.status < 500) {
				return answer;
			}
			await sleep(wait);
		}
		return await send({ body, method: "POST", path });
	}
	return async (
		what: string,
		channelId: string,
		message: { content?: string; embeds: Embed[] }
	): Promise<string | null> => {
		const answer = await deliver(`/channels/${channelId}/messages`, {
			...message,
			allowed_mentions: { parse: [] },
			enforce_nonce: true,
			nonce: crypto.randomUUID().replaceAll("-", "").slice(0, 25),
		});
		const ok = answer.status >= 200 && answer.status < 300;
		if (!ok && problems.get(what) !== answer.status) {
			log(
				`presence: warning: ${what}: Discord answered ${answer.status || "nothing"} posting (the bot needs View Channel, Send Messages and Embed Links there)`
			);
		}
		problems.set(what, ok ? 200 : answer.status);
		const id = ok ? field(answer.json, "id") : null;
		return typeof id === "string" ? id : null;
	};
}

export type Post = ReturnType<typeof createPoster>;

interface Cached {
	authorId: string;
	authorName: string;
	content: string;
}

export interface GuildLogsConfig {
	/** Channels whose messages are never logged (the log channels, the honeypot). */
	exclude: ReadonlySet<string>;
	guildId: string;
	members: string | null;
	messages: string | null;
	moderation: string | null;
}

export interface GuildLogsDeps {
	/** The bot's own id, from READY; null before it. */
	botId: () => string | null;
	/** Audit log reasons that start with this were posted by the honeypot already. */
	honeypotReason: string;
	post: Post;
}

const noText = "*No text*";
/** An edit older than this is no edit: Discord only refreshed the message. */
const EDIT_FRESH_MS = 60_000;
/** Waits between the tries to post while Discord does not answer. */
const POST_WAITS_MS = [1000, 3000] as const;
const notInMemory = "*Not in memory: sent before the bot started or long ago*";
const textOf = (text: string) => (text.trim() ? clip(text, TEXT_MAX) : noText);
const footer = (userId: string) => ({ text: `User ${userId}` });

export function createGuildLogs(config: GuildLogsConfig, deps: GuildLogsDeps) {
	const cache = new Map<string, Cached>();
	let membersOn = Boolean(config.members);
	let messagesOn = Boolean(config.messages);

	let cachedText = 0;

	const forget = (id: string) => {
		cachedText -= cache.get(id)?.content.length ?? 0;
		cache.delete(id);
	};

	const remember = (id: string, entry: Cached) => {
		forget(id);
		cache.set(id, entry);
		cachedText += entry.content.length;
		while (cache.size > MAX_CACHED || cachedText > MAX_CACHED_TEXT) {
			const oldest = cache.keys().next().value;
			if (oldest === undefined) {
				break;
			}
			forget(oldest);
		}
	};

	function onMember(type: string, data: unknown): void {
		const user = field(data, "user");
		const id = snowflake(field(user, "id"));
		const channel = config.members;
		if (!(id && channel && membersOn)) {
			return;
		}
		const joined = type === "GUILD_MEMBER_ADD";
		const avatar = field(user, "avatar");
		const bot = field(user, "bot") === true ? " (bot)" : "";
		deps.post("member log", channel, {
			embeds: [
				{
					color: joined ? Color.join : Color.leave,
					description: `<@${id}> ${userName(user)}${bot}`,
					fields: joined
						? [{ name: "Account created", value: `<t:${createdAt(id)}:R>` }]
						: undefined,
					footer: footer(id),
					thumbnail:
						typeof avatar === "string"
							? {
									url: `https://cdn.discordapp.com/avatars/${id}/${avatar}.png?size=128`,
								}
							: undefined,
					timestamp: new Date().toISOString(),
					title: joined ? "Member joined" : "Member left",
				},
			],
		});
	}

	/** A person's message in a logged channel: its id, channel and author, or null. */
	function personMessage(data: unknown) {
		const author = field(data, "author");
		const id = snowflake(field(data, "id"));
		const channelId = snowflake(field(data, "channel_id"));
		const authorId = snowflake(field(author, "id"));
		if (
			!(id && channelId && authorId) ||
			config.exclude.has(channelId) ||
			field(author, "bot") === true ||
			field(data, "webhook_id")
		) {
			return null;
		}
		return { author, authorId, channelId, id };
	}

	function onCreate(data: unknown): void {
		const m = personMessage(data);
		const content = field(data, "content");
		if (m && typeof content === "string") {
			remember(m.id, {
				authorId: m.authorId,
				authorName: userName(m.author),
				content,
			});
		}
	}

	function onUpdate(data: unknown, channel: string): void {
		const m = personMessage(data);
		const content = field(data, "content");
		// No edited_timestamp: Discord only added a link preview.
		if (
			!(m && typeof content === "string" && field(data, "edited_timestamp"))
		) {
			return;
		}
		const before = cache.get(m.id);
		if (before?.content === content) {
			return;
		}
		remember(m.id, {
			authorId: m.authorId,
			authorName: userName(m.author),
			content,
		});
		// Discord also sends old messages again, with their old edit time, when
		// it only refreshed a picture or a link.
		const edited = Date.parse(String(field(data, "edited_timestamp")));
		if (!before && Date.now() - edited > EDIT_FRESH_MS) {
			return;
		}
		const changed = changedPart(before?.content ?? "", content);
		const [after = noText, ...rest] = fieldPieces(changed.after);
		deps.post("message log", channel, {
			embeds: [
				{
					color: Color.edit,
					description: `<@${m.authorId}> ${userName(m.author)} in <#${m.channelId}> · [Jump to message](${jumpLink(config.guildId, m.channelId, m.id)})`,
					fields: [
						{
							name: "Before",
							value: before ? textOf(changed.before) : notInMemory,
						},
						{ name: "After", value: after },
						...rest.map((value) => ({ name: "After, continued", value })),
					],
					footer: footer(m.authorId),
					timestamp: new Date().toISOString(),
					title: "Message edited",
				},
			],
		});
	}

	function onDelete(data: unknown, channel: string): void {
		const id = snowflake(field(data, "id"));
		const channelId = snowflake(field(data, "channel_id"));
		const before = id ? cache.get(id) : undefined;
		if (!(id && channelId && before) || config.exclude.has(channelId)) {
			return;
		}
		forget(id);
		deps.post("message log", channel, {
			embeds: [
				{
					color: Color.delete,
					description: `<@${before.authorId}> ${before.authorName} in <#${channelId}>`,
					fields: [{ name: "Text", value: textOf(before.content) }],
					footer: footer(before.authorId),
					timestamp: new Date().toISOString(),
					title: "Message deleted",
				},
			],
		});
	}

	function onBulkDelete(data: unknown, channel: string): void {
		const ids = field(data, "ids");
		const channelId = snowflake(field(data, "channel_id"));
		if (!(Array.isArray(ids) && channelId) || config.exclude.has(channelId)) {
			return;
		}
		const lines: string[] = [];
		for (const raw of ids) {
			const id = snowflake(raw);
			const before = id ? cache.get(id) : undefined;
			if (id && before) {
				forget(id);
				lines.push(
					`<@${before.authorId}>: ${clip(before.content.replace(WHITESPACE, " "), TEXT_MAX) || noText}`
				);
			}
		}
		if (!lines.length) {
			return;
		}
		deps.post("message log", channel, {
			embeds: [
				{
					color: Color.delete,
					description: clip(
						`${ids.length} messages deleted in <#${channelId}>; ${lines.length} were in memory:\n${lines.join("\n")}`,
						DESCRIPTION_MAX
					),
					timestamp: new Date().toISOString(),
					title: "Messages deleted",
				},
			],
		});
	}

	function onAudit(data: unknown): void {
		const entry = moderationEntry(data);
		const channel = config.moderation;
		const by = snowflake(field(data, "user_id"));
		if (!(entry && channel)) {
			return;
		}
		if (
			by &&
			by === deps.botId() &&
			entry.reason?.startsWith(deps.honeypotReason)
		) {
			return;
		}
		const fields: NonNullable<Embed["fields"]> = [
			{ inline: true, name: "Member", value: `<@${entry.target}>` },
			{ inline: true, name: "By", value: by ? `<@${by}>` : "Unknown" },
			{
				name: "Reason",
				value: entry.reason ? clip(entry.reason, TEXT_MAX) : "No reason given",
			},
		];
		if (entry.until) {
			fields.push({
				name: "Until",
				value: `<t:${entry.until}:f> (<t:${entry.until}:R>)`,
			});
		}
		deps.post("moderation log", channel, {
			embeds: [
				{
					color: entry.color,
					fields,
					footer: footer(entry.target),
					timestamp: new Date().toISOString(),
					title: entry.title,
				},
			],
		});
	}

	/** Message events for the message log, which is on in `channel`. */
	function onMessageEvent(type: string, data: unknown, channel: string): void {
		switch (type) {
			case "MESSAGE_CREATE":
				onCreate(data);
				break;
			case "MESSAGE_UPDATE":
				onUpdate(data, channel);
				break;
			case "MESSAGE_DELETE":
				onDelete(data, channel);
				break;
			case "MESSAGE_DELETE_BULK":
				onBulkDelete(data, channel);
				break;
			default:
				break;
		}
	}

	return {
		/** Turns parts off whose privileged intent Discord refused. */
		intentsRefused(parts: { members: boolean; messages: boolean }) {
			membersOn = membersOn && !parts.members;
			messagesOn = messagesOn && !parts.messages;
			if (!messagesOn) {
				cache.clear();
				cachedText = 0;
			}
		},
		onEvent(type: string, data: unknown): void {
			if (field(data, "guild_id") !== config.guildId) {
				return;
			}
			if (type === "GUILD_MEMBER_ADD" || type === "GUILD_MEMBER_REMOVE") {
				onMember(type, data);
				return;
			}
			if (type === "GUILD_AUDIT_LOG_ENTRY_CREATE") {
				onAudit(data);
				return;
			}
			const channel = messagesOn ? config.messages : null;
			if (channel) {
				onMessageEvent(type, data, channel);
			}
		},
		/** Messages in memory now (for tests). */
		get cached(): number {
			return cache.size;
		},
	};
}

export type GuildLogs = ReturnType<typeof createGuildLogs>;

/** Audit log actions the moderation log shows. */
export const AuditAction = {
	ban: 22,
	kick: 20,
	memberUpdate: 24,
	unban: 23,
} as const;

/** A ban, unban, kick or timeout from an audit log entry, or null for anything else. */
export function moderationEntry(data: unknown): {
	color: number;
	reason: string | null;
	target: string;
	title: string;
	until: number | null;
} | null {
	const target = snowflake(field(data, "target_id"));
	const action = field(data, "action_type");
	const rawReason = field(data, "reason");
	const reason =
		typeof rawReason === "string" && rawReason.trim() ? rawReason.trim() : null;
	if (!target) {
		return null;
	}
	const base = { reason, target, until: null };
	if (action === AuditAction.ban) {
		return { ...base, color: Color.ban, title: "Member banned" };
	}
	if (action === AuditAction.unban) {
		return { ...base, color: Color.unban, title: "Member unbanned" };
	}
	if (action === AuditAction.kick) {
		return { ...base, color: Color.kick, title: "Member kicked" };
	}
	if (action !== AuditAction.memberUpdate) {
		return null;
	}
	const changes = field(data, "changes");
	const change = Array.isArray(changes)
		? changes.find((c) => field(c, "key") === "communication_disabled_until")
		: undefined;
	if (!change) {
		return null;
	}
	const until = Date.parse(String(field(change, "new_value") ?? ""));
	return Number.isFinite(until)
		? {
				...base,
				color: Color.timeout,
				title: "Member timed out",
				until: Math.floor(until / 1000),
			}
		: { ...base, color: Color.unban, title: "Timeout removed" };
}
