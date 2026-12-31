// One post to the staff log or a channel of the staff announcement page
// (webhooks.ts), sent at once and not written down: whoever posts it gets
// Discord's answer. It goes out as the titan.tf bot when the place has a
// channel, and through the place's webhook when it has none or Discord refuses
// the bot there (#1339). It is never published to servers following the channel.
import { ENV } from "../../env.server";
import { sendJsonWebhook, type WebhookAnswer } from "../../lib/webhook";
import { botHeaders, botMessage, botToken, DISCORD_API } from "./bot";
import { REFUSED } from "./post";
import {
	type DiscordPlace,
	type FeedEnv,
	feedTarget,
	feedWebhook,
} from "./webhooks";

export interface PlaceDeps {
	env?: FeedEnv;
	fetchImpl?: typeof fetch;
	token?: string | null;
}

/**
 * Discord's answer, or null when `place` has no channel and no webhook. `label`
 * names the post in the log and the failure counter.
 */
export async function sendToPlace(
	place: DiscordPlace,
	label: string,
	body: Record<string, unknown>,
	{ env = ENV, fetchImpl, token = botToken() }: PlaceDeps = {}
): Promise<WebhookAnswer | null> {
	const target = feedTarget(place, env, token);
	if (target?.kind !== "bot") {
		return target
			? await sendJsonWebhook(label, target.url, body, { fetchImpl })
			: null;
	}
	const answer = await sendJsonWebhook(
		label,
		`${DISCORD_API}/channels/${target.channelId}/messages`,
		botMessage(body),
		{ fetchImpl, headers: botHeaders(target.token) }
	);
	const webhook = REFUSED.includes(answer.status ?? 0)
		? feedWebhook(place, env)
		: null;
	return webhook
		? await sendJsonWebhook(label, webhook, body, { fetchImpl })
		: answer;
}
