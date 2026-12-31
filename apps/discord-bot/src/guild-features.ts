// The community server jobs that replace the old third-party bots (Carl-bot,
// the 42 bot, a starboard bot), run by the presence service. Each is off until
// its channel is set, and all need DISCORD_COMMUNITY_GUILD_ID:
//
//   DISCORD_LOG_MEMBERS_CHANNEL     joins and leaves        GUILD_MEMBERS (privileged)
//   DISCORD_LOG_MESSAGES_CHANNEL    edits and deletes       GUILD_MESSAGES, MESSAGE_CONTENT (privileged)
//   DISCORD_LOG_MODERATION_CHANNEL  bans, unbans, kicks,    GUILD_MODERATION
//                                   timeouts
//   DISCORD_STARBOARD_CHANNEL       the starboard           GUILD_MESSAGE_REACTIONS, GUILD_MESSAGES
//   DISCORD_STARBOARD_MIN           stars needed, default 3
//   DISCORD_HONEYPOT_CHANNEL        ban who writes there    GUILD_MESSAGES
//
// Only the intents of the jobs that are on are asked for. When the app's
// privileged intents are off in the Developer Portal, Discord closes with
// 4014; the gateway client then connects again without them and this turns
// off the jobs that needed them, with one log line naming them. A wrong
// setting turns off only its own job.
import { backendPost } from "./backend-post";
import {
	createDiscordQueue,
	type DiscordSend,
	trackSend,
} from "./discord-queue";
import type { RelayConfig } from "./dm-relay";
import { field, snowflake } from "./dm-reply";
import { createGuildLogs, createPoster, type Post } from "./guild-logs";
import { createHoneypot, HONEYPOT_REASON } from "./honeypot";
import { Intent } from "./intents";
import {
	createStarboard,
	DEFAULT_STARBOARD_MIN,
	type StarPosts,
} from "./starboard";

const SNOWFLAKE = /^\d{15,22}$/;
const MAX_STARBOARD_MIN = 100;

export interface GuildFeaturesConfig {
	guildId: string;
	honeypot: string | null;
	members: string | null;
	messages: string | null;
	moderation: string | null;
	starboard: { channelId: string; min: number } | null;
}

const CHANNELS = {
	honeypot: "DISCORD_HONEYPOT_CHANNEL",
	members: "DISCORD_LOG_MEMBERS_CHANNEL",
	messages: "DISCORD_LOG_MESSAGES_CHANNEL",
	moderation: "DISCORD_LOG_MODERATION_CHANNEL",
	starboard: "DISCORD_STARBOARD_CHANNEL",
} as const;

/** The settings (null when every job is off) and the problems, which name no value. */
export function guildFeaturesConfig(env: Record<string, string | undefined>): {
	config: GuildFeaturesConfig | null;
	problems: string[];
} {
	const problems: string[] = [];
	const channel = (name: string): string | null => {
		const value = env[name]?.trim() ?? "";
		if (value && !SNOWFLAKE.test(value)) {
			problems.push(`${name} must be a channel id; that job is off.`);
			return null;
		}
		return value || null;
	};
	const members = channel(CHANNELS.members);
	const messages = channel(CHANNELS.messages);
	const moderation = channel(CHANNELS.moderation);
	const starboardChannel = channel(CHANNELS.starboard);
	const honeypot = channel(CHANNELS.honeypot);
	if (!(members || messages || moderation || starboardChannel || honeypot)) {
		return { config: null, problems };
	}
	const guildId = env.DISCORD_COMMUNITY_GUILD_ID?.trim() ?? "";
	if (!SNOWFLAKE.test(guildId)) {
		problems.push(
			"DISCORD_COMMUNITY_GUILD_ID must be the server's id; the logs, starboard and honeypot are off."
		);
		return { config: null, problems };
	}
	const minText = env.DISCORD_STARBOARD_MIN?.trim();
	let min = minText ? Number(minText) : DEFAULT_STARBOARD_MIN;
	if (!Number.isInteger(min) || min < 1 || min > MAX_STARBOARD_MIN) {
		problems.push(
			`DISCORD_STARBOARD_MIN must be 1 to ${MAX_STARBOARD_MIN}; using ${DEFAULT_STARBOARD_MIN}.`
		);
		min = DEFAULT_STARBOARD_MIN;
	}
	return {
		config: {
			guildId,
			honeypot,
			members,
			messages,
			moderation,
			starboard: starboardChannel ? { channelId: starboardChannel, min } : null,
		},
		problems,
	};
}

/** The intents the jobs that are on need, each once. */
export function featureIntents(config: GuildFeaturesConfig): number[] {
	const bits: number[] = [];
	if (config.members) {
		bits.push(Intent.GuildMembers);
	}
	if (config.messages) {
		bits.push(Intent.GuildMessages, Intent.MessageContent);
	}
	if (config.moderation) {
		bits.push(Intent.GuildModeration);
	}
	if (config.starboard) {
		bits.push(Intent.GuildMessageReactions, Intent.GuildMessages);
	}
	if (config.honeypot) {
		bits.push(Intent.GuildMessages);
	}
	return [...new Set(bits)];
}

/** "member log on, message log off, ..." for the start line. */
export function describeFeatures(config: GuildFeaturesConfig): string {
	const parts = [
		["member log", config.members],
		["message log", config.messages],
		["moderation log", config.moderation],
		["starboard", config.starboard],
		["honeypot", config.honeypot],
	] as const;
	return parts.map(([name, on]) => `${name} ${on ? "on" : "off"}`).join(", ");
}

export interface GuildFeaturesDeps {
	/** The API, which keeps the starboard posts. Without it only Discord is asked. */
	backend?: RelayConfig | null;
	fetch?: (input: string, init?: RequestInit) => Promise<Response>;
	log: (line: string) => void;
	/** Defaults to a rate limited queue with the bot token. */
	send?: DiscordSend;
	setTimeout?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
	token: string;
}

export interface GuildFeatures {
	/** Sends the log posts and starboard updates that still wait, before a stop. */
	drain: () => Promise<void>;
	intents: number[];
	onEvent: (type: string, data: unknown) => void;
	/** Discord refused these privileged intents (4014): their jobs go off. */
	onIntentsRefused: (dropped: number[]) => void;
	/** Waits for the honeypot and starboard work in flight (for tests). */
	settled: () => Promise<void>;
}

/** The starboard posts the API keeps; null while it does not answer. */
function starPosts(
	backend: RelayConfig,
	{ fetch: fetchImpl = fetch, log }: GuildFeaturesDeps
): StarPosts {
	const ask = backendPost(backend, fetchImpl);
	let down = false;
	return async (messageId, postId) => {
		try {
			const answer = await ask("/starboard/post", {
				messageId,
				...(postId === undefined ? {} : { postId }),
			});
			down = false;
			return {
				posted: field(answer, "posted") === true,
				postId: snowflake(field(answer, "postId")),
			};
		} catch {
			if (!down) {
				log(
					"presence: warning: starboard: the API did not answer; new posts wait"
				);
			}
			down = true;
			return null;
		}
	};
}

export function createGuildFeatures(
	config: GuildFeaturesConfig,
	deps: GuildFeaturesDeps
): GuildFeatures {
	const { idle, send } = trackSend(
		deps.send ??
			createDiscordQueue({
				fetch: deps.fetch,
				log: deps.log,
				token: deps.token,
			})
	);
	const deliver = createPoster(send, deps.log);
	/** Posts under way, also one that waits for its next try. */
	const posting = new Set<Promise<string | null>>();
	const post: Post = (...args) => {
		const posted: Promise<string | null> = deliver(...args).finally(() => {
			posting.delete(posted);
		});
		posting.add(posted);
		return posted;
	};
	let botId: string | null = null;
	const exclude = new Set(
		[
			config.members,
			config.messages,
			config.moderation,
			config.honeypot,
			config.starboard?.channelId,
		].filter((id): id is string => Boolean(id))
	);
	const logs =
		config.members || config.messages || config.moderation
			? createGuildLogs(
					{
						exclude,
						guildId: config.guildId,
						members: config.members,
						messages: config.messages,
						moderation: config.moderation,
					},
					{ botId: () => botId, honeypotReason: HONEYPOT_REASON, post }
				)
			: null;
	const honeypot = config.honeypot
		? createHoneypot({
				channelId: config.honeypot,
				guildId: config.guildId,
				log: deps.log,
				logChannelId: config.moderation,
				post,
				send,
			})
		: null;
	const starboard = config.starboard
		? createStarboard({
				botId: () => botId,
				channelId: config.starboard.channelId,
				exclude,
				guildId: config.guildId,
				log: deps.log,
				min: config.starboard.min,
				post,
				posts: deps.backend ? starPosts(deps.backend, deps) : undefined,
				send,
				setTimeout: deps.setTimeout,
			})
		: null;

	async function settled(): Promise<void> {
		await Promise.all([honeypot?.settled(), starboard?.settled()]);
	}

	return {
		async drain() {
			starboard?.readNow();
			await settled();
			await Promise.allSettled([...posting]);
			await idle();
		},
		intents: featureIntents(config),
		onEvent(type, data) {
			if (type === "READY") {
				botId = snowflake(field(field(data, "user"), "id"));
				return;
			}
			logs?.onEvent(type, data);
			honeypot?.onEvent(type, data);
			starboard?.onEvent(type, data);
		},
		onIntentsRefused(dropped) {
			const members =
				Boolean(config.members) && dropped.includes(Intent.GuildMembers);
			const messages =
				Boolean(config.messages) && dropped.includes(Intent.MessageContent);
			logs?.intentsRefused({ members, messages });
			const off = [
				...(members ? ["member log (Server Members Intent)"] : []),
				...(messages ? ["message log (Message Content Intent)"] : []),
			];
			if (off.length) {
				deps.log(
					`presence: warning: Discord refused privileged intents, so these are off: ${off.join(", ")}. Switch them on in the Developer Portal > Bot and restart.`
				);
			}
		},
		settled,
	};
}
