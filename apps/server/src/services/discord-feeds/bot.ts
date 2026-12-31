// Posting as the titan.tf bot (#1339). A feed with a channel id posts through
// Discord's API with the bot's token instead of a webhook, so every post shows
// the one titan.tf bot, not a webhook with its own name and picture. In an
// announcement channel the post is also published to the servers that follow
// it. The token is the Discord bot's own (apps/discord-bot): DISCORD_BOT_TOKEN.
import { ENV } from "../../env.server";
import { logEvent } from "../../lib/request-log";

export const DISCORD_API = "https://discord.com/api/v10";
const TIMEOUT_MS = 10_000;
/** Discord's channel type of an announcement channel. */
const GUILD_ANNOUNCEMENT = 5;
const TOKEN_RE = /^[\w.-]+$/;

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** The bot's token, or null when the server has none (feeds use webhooks). */
export function botToken(
	env: { DISCORD_BOT_TOKEN?: string } = ENV
): string | null {
	const token = env.DISCORD_BOT_TOKEN?.trim();
	return token && TOKEN_RE.test(token) ? token : null;
}

export function botHeaders(token: string): Record<string, string> {
	return {
		authorization: `Bot ${token}`,
		"content-type": "application/json",
		"user-agent": "DiscordBot (https://titan.tf, 1.0)",
	};
}

/** A webhook message as the bot sends it: no webhook-only fields. */
export function botMessage(body: unknown): unknown {
	if (!body || typeof body !== "object") {
		return body;
	}
	const {
		avatar_url: _avatar,
		thread_name: _thread,
		username: _username,
		...message
	} = body as Record<string, unknown>;
	return message;
}

/** The request that posts `body` as the bot in `channelId`. */
export function botRequest(
	channelId: string,
	token: string,
	body: unknown
): { init: RequestInit; url: string } {
	return {
		init: {
			body: JSON.stringify(botMessage(body)),
			headers: botHeaders(token),
			method: "POST",
			signal: AbortSignal.timeout(TIMEOUT_MS),
		},
		url: `${DISCORD_API}/channels/${channelId}/messages`,
	};
}

/** Channel id -> is an announcement channel, once Discord told us. */
const announcementChannels = new Map<string, boolean>();

async function isAnnouncementChannel(
	channelId: string,
	token: string,
	fetchImpl: FetchLike
): Promise<boolean> {
	const known = announcementChannels.get(channelId);
	if (known !== undefined) {
		return known;
	}
	const res = await fetchImpl(`${DISCORD_API}/channels/${channelId}`, {
		headers: botHeaders(token),
		method: "GET",
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	if (!res.ok) {
		// Not remembered: the next post asks again.
		throw new Error(`channel lookup answered ${res.status}`);
	}
	const channel = (await res.json().catch(() => null)) as {
		type?: unknown;
	} | null;
	const announcement = channel?.type === GUILD_ANNOUNCEMENT;
	announcementChannels.set(channelId, announcement);
	return announcement;
}

/**
 * Publishes a sent message to the servers following its channel, when the
 * channel is an announcement channel. The message is already posted, so this
 * never throws and never makes the post count as failed.
 */
export async function crosspost(
	channelId: string,
	token: string,
	messageId: string,
	fetchImpl: FetchLike
): Promise<"crossposted" | "failed" | "not-announcement"> {
	try {
		if (!(await isAnnouncementChannel(channelId, token, fetchImpl))) {
			return "not-announcement";
		}
		const res = await fetchImpl(
			`${DISCORD_API}/channels/${channelId}/messages/${messageId}/crosspost`,
			{
				headers: botHeaders(token),
				method: "POST",
				signal: AbortSignal.timeout(TIMEOUT_MS),
			}
		);
		if (res.ok) {
			return "crossposted";
		}
		logEvent("warn", {
			action: "discord-feed.crosspost-failed",
			feed: { status: res.status },
		});
	} catch (error) {
		logEvent("warn", { action: "discord-feed.crosspost-failed" }, error);
	}
	return "failed";
}
