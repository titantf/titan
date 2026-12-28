// The starboard: a message that reaches DISCORD_STARBOARD_MIN ⭐ reactions
// (default 3) gets one post in the starboard channel, a copy of it with a link
// back, and that post is edited as the count changes. It asks for the
// GUILD_MESSAGE_REACTIONS intent and reads the message itself over REST, so
// the count is Discord's own. The text shows only while the app's Message
// Content intent is on in the Developer Portal; without it the post still
// shows the author, the picture and the link.
//
// Only a message that everybody who can see the starboard can see anyway is
// copied (channel-access.ts). When Discord does not say so, nothing is posted
// or edited.
//
// A burst of reactions on one message is read once (READ_DELAY_MS). After a
// restart the posts are found again among the bot's own recent posts in the
// channel by the message id in their footer, so a message never gets two.
// A post staff delete stays deleted. Log lines hold no ids and no text.
import { everybodySees } from "./channel-access";
import type { DiscordSend } from "./discord-queue";
import { field, snowflake } from "./dm-reply";
import { clip, type Embed, jumpLink, type Post, userName } from "./guild-logs";

export const STAR = "⭐";
export const DEFAULT_STARBOARD_MIN = 3;
/** Reactions on one message within this are read together. */
export const READ_DELAY_MS = 2000;
/** Own posts read back after a restart. */
const LOOKBACK = 100;
/** Starred messages remembered; the oldest go first. */
const MAX_TRACKED = 2000;
const STAR_COLOR = 0xff_ac_33;
const IMAGE_TYPE = /^image\//;
const IMAGE_NAME = /\.(png|jpe?g|gif|webp)$/i;
const REACTION_EVENTS = new Set([
	"MESSAGE_REACTION_ADD",
	"MESSAGE_REACTION_REMOVE",
	"MESSAGE_REACTION_REMOVE_ALL",
	"MESSAGE_REACTION_REMOVE_EMOJI",
]);

type TimerHandle = ReturnType<typeof setTimeout>;

export interface StarboardDeps {
	/** The bot's own id, from READY; null before it. */
	botId: () => string | null;
	channelId: string;
	/** Channels whose messages are never starred (the logs, the honeypot). */
	exclude: ReadonlySet<string>;
	guildId: string;
	log: (line: string) => void;
	min: number;
	post: Post;
	send: DiscordSend;
	setTimeout?: (fn: () => void, ms: number) => TimerHandle;
}

interface Tracked {
	count: number;
	/** The starboard post, null once staff deleted it. */
	postId: string | null;
}

/** The ⭐ count of a message from its reactions. */
export function starCount(message: unknown): number {
	const reactions = field(message, "reactions");
	if (!Array.isArray(reactions)) {
		return 0;
	}
	const star = reactions.find((r) => {
		const emoji = field(r, "emoji");
		return field(emoji, "name") === STAR && !field(emoji, "id");
	});
	const count = field(star, "count");
	return typeof count === "number" ? count : 0;
}

function firstImage(message: unknown): string | null {
	const attachments = field(message, "attachments");
	if (!Array.isArray(attachments)) {
		return null;
	}
	for (const a of attachments) {
		const url = field(a, "url");
		const type = field(a, "content_type");
		const name = String(field(a, "filename") ?? "");
		if (
			typeof url === "string" &&
			(IMAGE_TYPE.test(String(type ?? "")) || IMAGE_NAME.test(name))
		) {
			return url;
		}
	}
	return null;
}

/** The starboard post for a message with `count` stars. */
export function starPost(
	guildId: string,
	channelId: string,
	messageId: string,
	message: unknown,
	count: number
): { content: string; embeds: Embed[] } {
	const author = field(message, "author");
	const authorId = snowflake(field(author, "id"));
	const avatar = field(author, "avatar");
	const content = field(message, "content");
	const image = firstImage(message);
	const timestamp = field(message, "timestamp");
	return {
		content: `${STAR} **${count}** · <#${channelId}>`,
		embeds: [
			{
				color: STAR_COLOR,
				description:
					typeof content === "string" && content.trim()
						? clip(content, 4000)
						: undefined,
				fields: [
					{
						name: "Source",
						value: `[Jump to message](${jumpLink(guildId, channelId, messageId)})`,
					},
				],
				footer: { text: messageId },
				image: image ? { url: image } : undefined,
				thumbnail:
					authorId && typeof avatar === "string"
						? {
								url: `https://cdn.discordapp.com/avatars/${authorId}/${avatar}.png?size=64`,
							}
						: undefined,
				timestamp: typeof timestamp === "string" ? timestamp : undefined,
				title: userName(author),
			},
		],
	};
}

export function createStarboard(deps: StarboardDeps) {
	const later = deps.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
	const tracked = new Map<string, Tracked>();
	/** The read each message waits for. */
	const waiting = new Map<string, () => void>();
	/** The update running per message: the next waits for it, so none posts twice. */
	const running = new Map<string, Promise<void>>();
	let foundOwn = false;
	let problem = 0;
	let lastOpen: boolean | null = true;

	const ok = (status: number) => status >= 200 && status < 300;

	function warn(status: number, what: string) {
		if (status !== problem) {
			deps.log(
				`presence: warning: starboard: Discord answered ${status || "nothing"} ${what}`
			);
		}
		problem = status;
	}

	/** Whether a message of this channel may be shown to all who see the starboard. */
	async function isOpen(channelId: string): Promise<boolean> {
		const open = await everybodySees(deps.send, {
			boardId: deps.channelId,
			botId: deps.botId(),
			channelId,
			guildId: deps.guildId,
		});
		if (open !== lastOpen && !open) {
			deps.log(
				open === null
					? "presence: warning: starboard: Discord did not say who can see a channel; nothing posted"
					: "presence: starboard: a starred message is in a channel that not everybody can see; not posted"
			);
		}
		lastOpen = open;
		return open === true;
	}

	function track(messageId: string, entry: Tracked) {
		tracked.delete(messageId);
		tracked.set(messageId, entry);
		if (tracked.size > MAX_TRACKED) {
			const oldest = tracked.keys().next().value;
			if (oldest !== undefined) {
				tracked.delete(oldest);
			}
		}
	}

	/** Once after a start: the bot's own posts already in the channel. */
	async function findOwn(): Promise<void> {
		const bot = deps.botId();
		if (foundOwn || !bot) {
			return;
		}
		const answer = await deps.send({
			method: "GET",
			path: `/channels/${deps.channelId}/messages?limit=${LOOKBACK}`,
		});
		if (!(ok(answer.status) && Array.isArray(answer.json))) {
			warn(answer.status, "reading the starboard channel");
			return;
		}
		foundOwn = true;
		for (const row of [...answer.json].reverse()) {
			const embeds = field(row, "embeds");
			const source = Array.isArray(embeds)
				? snowflake(field(field(embeds[0], "footer"), "text"))
				: null;
			const id = snowflake(field(row, "id"));
			if (source && id && field(field(row, "author"), "id") === bot) {
				track(source, { count: -1, postId: id });
			}
		}
	}

	async function edit(
		messageId: string,
		post: Tracked,
		body: ReturnType<typeof starPost>
	): Promise<void> {
		const answer = await deps.send({
			body: { ...body, allowed_mentions: { parse: [] } },
			method: "PATCH",
			path: `/channels/${deps.channelId}/messages/${post.postId}`,
		});
		if (answer.status === 404) {
			track(messageId, { ...post, postId: null });
		} else if (ok(answer.status)) {
			track(messageId, post);
		} else {
			warn(answer.status, "editing a starboard post");
		}
	}

	async function refresh(channelId: string, messageId: string): Promise<void> {
		const answer = await deps.send({
			method: "GET",
			path: `/channels/${channelId}/messages/${messageId}`,
		});
		if (!ok(answer.status)) {
			// 404: the message is gone; anything else is worth a line.
			if (answer.status !== 404) {
				warn(answer.status, "reading a starred message");
			}
			return;
		}
		const count = starCount(answer.json);
		await findOwn();
		const known = tracked.get(messageId);
		const nothingToDo = known
			? known.count === count || !known.postId
			: count < deps.min;
		if (nothingToDo || !(await isOpen(channelId))) {
			return;
		}
		const body = starPost(
			deps.guildId,
			channelId,
			messageId,
			answer.json,
			count
		);
		if (known?.postId) {
			await edit(messageId, { count, postId: known.postId }, body);
			return;
		}
		const postId = await deps.post("starboard", deps.channelId, body);
		if (postId) {
			track(messageId, { count, postId });
			deps.log("presence: starboard: posted a message");
		}
	}

	return {
		onEvent(type: string, data: unknown): void {
			if (
				!REACTION_EVENTS.has(type) ||
				field(data, "guild_id") !== deps.guildId
			) {
				return;
			}
			const emoji = field(data, "emoji");
			if (
				type !== "MESSAGE_REACTION_REMOVE_ALL" &&
				field(emoji, "name") !== STAR
			) {
				return;
			}
			const channelId = snowflake(field(data, "channel_id"));
			const messageId = snowflake(field(data, "message_id"));
			if (
				!(channelId && messageId) ||
				channelId === deps.channelId ||
				deps.exclude.has(channelId) ||
				waiting.has(messageId)
			) {
				return;
			}
			const read = () => {
				if (!waiting.delete(messageId)) {
					return;
				}
				const job = (running.get(messageId) ?? Promise.resolve())
					.then(() => refresh(channelId, messageId))
					.catch(() => {
						deps.log("presence: warning: starboard: updating a post failed");
					})
					.finally(() => {
						if (running.get(messageId) === job) {
							running.delete(messageId);
						}
					});
				running.set(messageId, job);
			};
			waiting.set(messageId, read);
			later(read, READ_DELAY_MS);
		},
		/** Reads the messages that still wait at once, before a stop. */
		readNow(): void {
			for (const read of [...waiting.values()]) {
				read();
			}
		},
		/** Waits for the posts being updated. */
		async settled(): Promise<void> {
			await Promise.all([...running.values()]);
		},
	};
}

export type Starboard = ReturnType<typeof createStarboard>;
