// Where each feed posts. With the bot's token (bot.ts) and the feed's channel
// in DISCORD_FEED_CHANNELS ("tickets=123,forum=456"), the feed posts as the
// titan.tf bot in that channel (#1339); otherwise through its webhook, as
// before, and also when Discord refuses the bot there. Webhook addresses and
// the token are secrets and live only in the server's environment. A feed with
// neither is off. The staff log and the channels staff write announcements in
// are placed the same way, but keep no feed of posts (place.ts).
import type { DiscordFeed } from "@hype/db";
import { ENV } from "../../env.server";
import { botToken } from "./bot";

export const WEBHOOK_RE =
	/^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+$/;

const CHANNEL_ID_RE = /^\d{17,20}$/;
const PAIR_SEPARATOR_RE = /[\s,]+/;

/** A feed, the staff log, or a channel of the staff announcement page. */
export type DiscordPlace =
	| DiscordFeed
	| "news"
	| "rules"
	| "staff-log"
	| "updates";

/** Where a feed's posts go: as the bot into a channel, or a webhook. */
export type FeedTarget =
	| { channelId: string; kind: "bot"; token: string }
	| { kind: "webhook"; url: string };

/** The environment variables that place the feeds. */
export type FeedEnv = Partial<
	Record<
		| "CASINO_DISCORD_WEBHOOK_URL"
		| "DISCORD_ACTIVITY_WEBHOOK_URL"
		| "DISCORD_ANNOUNCEMENTS_WEBHOOK_URL"
		| "DISCORD_CHALLENGES_WEBHOOK_URL"
		| "DISCORD_EVENTS_WEBHOOK_URL"
		| "DISCORD_FEED_CHANNELS"
		| "DISCORD_FORUM_WEBHOOK_URL"
		| "DISCORD_RAIDS_WEBHOOK_URL"
		| "DISCORD_STEAM_GROUP_WEBHOOK_URL"
		| "DISCORD_TF2_NEWS_WEBHOOK_URL"
		| "DISCORD_WEBHOOK_NEWS"
		| "DISCORD_WEBHOOK_RULES"
		| "DISCORD_WEBHOOK_UPDATES"
		| "DISCORD_X_WEBHOOK_URL"
		| "GAME_ADMIN_DISCORD_WEBHOOK"
		| "SUPPORT_DISCORD_WEBHOOK_URL"
		| "WORKSHOP_DISCORD_WEBHOOK_URL",
		string | undefined
	>
>;

const webhooks: Record<DiscordPlace, (env: FeedEnv) => string | undefined> = {
	activity: (env) => env.DISCORD_ACTIVITY_WEBHOOK_URL,
	announcements: (env) => env.DISCORD_ANNOUNCEMENTS_WEBHOOK_URL,
	casino: (env) => env.CASINO_DISCORD_WEBHOOK_URL,
	challenges: (env) => env.DISCORD_CHALLENGES_WEBHOOK_URL,
	events: (env) => env.DISCORD_EVENTS_WEBHOOK_URL,
	forum: (env) => env.DISCORD_FORUM_WEBHOOK_URL,
	news: (env) => env.DISCORD_WEBHOOK_NEWS,
	raids: (env) => env.DISCORD_RAIDS_WEBHOOK_URL,
	rules: (env) => env.DISCORD_WEBHOOK_RULES,
	// Its webhook is on the servers settings page (servers/jobs.ts).
	seeds: () => undefined,
	"staff-log": (env) => env.GAME_ADMIN_DISCORD_WEBHOOK,
	"steam-group": (env) => env.DISCORD_STEAM_GROUP_WEBHOOK_URL,
	"tf2-news": (env) => env.DISCORD_TF2_NEWS_WEBHOOK_URL,
	tickets: (env) => env.SUPPORT_DISCORD_WEBHOOK_URL,
	updates: (env) => env.DISCORD_WEBHOOK_UPDATES,
	votes: (env) => env.WORKSHOP_DISCORD_WEBHOOK_URL,
	x: (env) => env.DISCORD_X_WEBHOOK_URL,
};

/**
 * DISCORD_FEED_CHANNELS as feed -> channel id. Pairs are split by commas,
 * spaces or new lines; a pair with an unknown feed or a malformed id is left
 * out (that feed keeps its webhook).
 */
export function feedChannels(
	value: string | undefined
): Partial<Record<DiscordPlace, string>> {
	const channels: Partial<Record<DiscordPlace, string>> = {};
	for (const pair of (value ?? "").split(PAIR_SEPARATOR_RE)) {
		const [feed, id] = pair.split("=").map((part) => part.trim());
		if (feed && id && Object.hasOwn(webhooks, feed) && CHANNEL_ID_RE.test(id)) {
			channels[feed as DiscordPlace] = id;
		}
	}
	return channels;
}

interface FeedPlace {
	channel?: string;
	webhook?: string;
}

function placeOf(feed: DiscordPlace, env: FeedEnv): FeedPlace {
	const channels = feedChannels(env.DISCORD_FEED_CHANNELS);
	const own = { channel: channels[feed], webhook: webhooks[feed](env)?.trim() };
	// Raids have their own place when either of theirs is set, else events'.
	if (feed === "raids" && !(own.channel || own.webhook)) {
		return placeOf("events", env);
	}
	return own;
}

/**
 * The feed's target, or null when the feed is off. The bot wins when it has a
 * token and the feed a channel.
 */
export function feedTarget(
	feed: DiscordPlace,
	env: FeedEnv = ENV,
	token: string | null = botToken()
): FeedTarget | null {
	const place = placeOf(feed, env);
	if (token && place.channel) {
		return { channelId: place.channel, kind: "bot", token };
	}
	const url = place.webhook;
	return url && WEBHOOK_RE.test(url) ? { kind: "webhook", url } : null;
}

/** The feed's webhook, or null when it has none (the bot may still post). */
export function feedWebhook(
	feed: DiscordPlace,
	env: FeedEnv = ENV
): string | null {
	const url = placeOf(feed, env).webhook;
	return url && WEBHOOK_RE.test(url) ? url : null;
}
