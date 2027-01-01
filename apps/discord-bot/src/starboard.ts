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
// When the message is deleted, its post goes too (GUILD_MESSAGES tells of it):
// what staff or the author took down does not stay readable on the starboard.
// An edit of the message changes its post for the same reason.
//
// A burst of reactions on one message is read once (READ_DELAY_MS). The API
// keeps which message has which post, so a message never gets two, also after a
// restart, and a post staff delete stays deleted. A message the API does not
// know is looked up among the bot's own posts by the message id in their
// footer. While neither can be read nothing is posted: the next star tries
// again. Log lines hold no ids and no text.
import { everybodySees } from "./channel-access";
import type { DiscordSend } from "./discord-queue";
import { field, snowflake } from "./dm-reply";
import { type Embed, jumpLink, type Post, userName } from "./guild-logs";
import { firstImage } from "./starboard-image";
import { clip } from "./text";

export const STAR = "⭐";
export const DEFAULT_STARBOARD_MIN = 3;
/** Reactions on one message within this are read together. */
export const READ_DELAY_MS = 2000;
/** Posts read at once when the starboard is searched, and how many times. */
const PAGE = 100;
const MAX_PAGES = 10;
/** Starred messages remembered; the oldest go first. */
const MAX_TRACKED = 2000;
const STAR_COLOR = 0xff_ac_33;
const REACTION_EVENTS = new Set([
	"MESSAGE_REACTION_ADD",
	"MESSAGE_REACTION_REMOVE",
	"MESSAGE_REACTION_REMOVE_ALL",
	"MESSAGE_REACTION_REMOVE_EMOJI",
]);
const DELETE_EVENTS = new Set(["MESSAGE_DELETE", "MESSAGE_DELETE_BULK"]);

type TimerHandle = ReturnType<typeof setTimeout>;

/**
 * Asks the API which post a message got, or tells it with `postId` (null once
 * the post is deleted). Null when the API does not answer.
 */
export type StarPosts = (
	messageId: string,
	postId?: string | null
) => Promise<{ posted: boolean; postId: string | null } | null>;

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
	/** Left out: only the channel itself is searched. */
	posts?: StarPosts;
	send: DiscordSend;
	setTimeout?: (fn: () => void, ms: number) => TimerHandle;
}

interface Tracked {
	count: number;
	/** The starboard post, null once it is deleted. */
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
	/** The posts of deleted messages go one by one, also after a big clean-up. */
	let removals = Promise.resolve();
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

	/** The newest id among these rows; `after` when none is newer. */
	const newestOf = (rows: unknown[], after: string): string =>
		rows
			.map((row) => snowflake(field(row, "id")) ?? after)
			.reduce((a, b) => (BigInt(b) > BigInt(a) ? b : a), after);

	/** The bot's post for this message among these rows of the starboard. */
	function postIn(rows: unknown[], bot: string, messageId: string) {
		const row = rows.find((r) => {
			const embeds = field(r, "embeds");
			return (
				field(field(r, "author"), "id") === bot &&
				Array.isArray(embeds) &&
				field(field(embeds[0], "footer"), "text") === messageId
			);
		});
		return snowflake(field(row, "id"));
	}

	/**
	 * Searches the starboard from the message on (its post is always newer).
	 * Undefined when there is no post, null when Discord did not say.
	 */
	async function searchChannel(
		messageId: string
	): Promise<Tracked | null | undefined> {
		const bot = deps.botId();
		if (!bot) {
			return null;
		}
		let after = messageId;
		for (let page = 0; page < MAX_PAGES; page += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each page starts where the last one ended
			const answer = await deps.send({
				method: "GET",
				path: `/channels/${deps.channelId}/messages?after=${after}&limit=${PAGE}`,
			});
			const rows = answer.json;
			if (!(ok(answer.status) && Array.isArray(rows))) {
				warn(answer.status, "reading the starboard channel");
				return null;
			}
			const postId = postIn(rows, bot, messageId);
			if (postId) {
				await deps.posts?.(messageId, postId);
				return { count: -1, postId };
			}
			if (rows.length < PAGE) {
				return;
			}
			after = newestOf(rows, after);
		}
		deps.log(
			"presence: warning: starboard: too many posts to search; nothing posted"
		);
		return null;
	}

	/**
	 * The post a message got before this start. Undefined when it has none, null
	 * when nobody can say. Below the minimum the channel is not searched.
	 */
	async function earlierPost(
		messageId: string,
		wanted: boolean
	): Promise<Tracked | null | undefined> {
		if (deps.posts) {
			const saved = await deps.posts(messageId);
			if (!saved) {
				return null;
			}
			if (saved.posted) {
				return { count: -1, postId: saved.postId };
			}
		}
		return wanted ? await searchChannel(messageId) : undefined;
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
			await deps.posts?.(messageId, null);
		} else if (ok(answer.status)) {
			track(messageId, post);
		} else {
			warn(answer.status, "editing a starboard post");
		}
	}

	/** Deletes the post of a message that is gone; one the API knows, or this run. */
	async function removePost(messageId: string): Promise<void> {
		const known =
			tracked.get(messageId) ?? (await earlierPost(messageId, false));
		if (!known?.postId) {
			return;
		}
		const { status } = await deps.send({
			method: "DELETE",
			path: `/channels/${deps.channelId}/messages/${known.postId}`,
		});
		// 404: staff deleted the post already.
		if (!(ok(status) || status === 404)) {
			warn(status, "deleting a starboard post");
			return;
		}
		track(messageId, { ...known, postId: null });
		await deps.posts?.(messageId, null);
		deps.log("presence: starboard: deleted the post of a deleted message");
	}

	async function refresh(channelId: string, messageId: string): Promise<void> {
		const answer = await deps.send({
			method: "GET",
			path: `/channels/${channelId}/messages/${messageId}`,
		});
		if (!ok(answer.status)) {
			// 404: the message is gone; anything else is worth a line.
			if (answer.status === 404) {
				await removePost(messageId);
			} else {
				warn(answer.status, "reading a starred message");
			}
			return;
		}
		const count = starCount(answer.json);
		const known =
			tracked.get(messageId) ??
			(await earlierPost(messageId, count >= deps.min));
		if (known === null) {
			return;
		}
		if (known) {
			track(messageId, known);
		}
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
			await deps.posts?.(messageId, postId);
			deps.log("presence: starboard: posted a message");
		}
	}

	/** Does `work` for a message once the update it already has is done. */
	function run(messageId: string, work: () => Promise<void>): Promise<void> {
		const job = (running.get(messageId) ?? Promise.resolve())
			.then(work)
			.catch(() => {
				deps.log("presence: warning: starboard: updating a post failed");
			})
			.finally(() => {
				if (running.get(messageId) === job) {
					running.delete(messageId);
				}
			});
		running.set(messageId, job);
		return job;
	}

	/** Messages were deleted: their reads are off and their posts go. */
	function onDeleted(type: string, data: unknown): void {
		const channelId = snowflake(field(data, "channel_id"));
		if (
			!channelId ||
			channelId === deps.channelId ||
			deps.exclude.has(channelId)
		) {
			return;
		}
		const ids =
			type === "MESSAGE_DELETE" ? [field(data, "id")] : field(data, "ids");
		for (const id of Array.isArray(ids) ? ids : []) {
			const messageId = snowflake(id);
			if (messageId) {
				waiting.delete(messageId);
				removals = removals.then(() =>
					run(messageId, () => removePost(messageId))
				);
			}
		}
	}

	/** A message was edited: its post, if it has one, shows the new text. */
	function onEdited(data: unknown): void {
		const channelId = snowflake(field(data, "channel_id"));
		const messageId = snowflake(field(data, "id"));
		// No edited_timestamp: Discord only added a link preview.
		if (
			!(channelId && messageId && field(data, "edited_timestamp")) ||
			channelId === deps.channelId ||
			deps.exclude.has(channelId)
		) {
			return;
		}
		run(messageId, async () => {
			const known =
				tracked.get(messageId) ?? (await earlierPost(messageId, false));
			if (known?.postId) {
				track(messageId, { ...known, count: -1 });
				await refresh(channelId, messageId);
			}
		});
	}

	return {
		onEvent(type: string, data: unknown): void {
			if (field(data, "guild_id") !== deps.guildId) {
				return;
			}
			if (DELETE_EVENTS.has(type)) {
				onDeleted(type, data);
				return;
			}
			if (type === "MESSAGE_UPDATE") {
				onEdited(data);
				return;
			}
			if (!REACTION_EVENTS.has(type)) {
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
				run(messageId, () => refresh(channelId, messageId));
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
			await Promise.all([removals, ...running.values()]);
		},
	};
}

export type Starboard = ReturnType<typeof createStarboard>;
