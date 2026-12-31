// Discord announcements (legacy discord.php, external/admin/discord.php and
// discord_api.php). The client only picks a channel key. A post comes from the
// titan.tf bot in the channel DISCORD_FEED_CHANNELS names for that key
// (news, rules, updates), else through the key's webhook (DISCORD_WEBHOOK_NEWS,
// _RULES, _UPDATES): see services/discord-feeds/place.ts. Both are server-side
// config (legacy exposed the webhooks in the HTML and posted to whatever URL the
// client sent → SSRF). DISCORD_API_KEY is the Bearer key for
// POST /api/admin/discord/updates.

import { randomInt } from "@hype/db/lib/fair";

import { type PlaceDeps, sendToPlace } from "../discord-feeds/place";
import { feedTarget } from "../discord-feeds/webhooks";
import { AdminError } from "./errors";

export const DISCORD_CHANNEL_KEYS = ["news", "rules", "updates"] as const;
export type DiscordChannel = (typeof DISCORD_CHANNEL_KEYS)[number];

export function listChannels() {
	return DISCORD_CHANNEL_KEYS.map((key) => ({
		configured: feedTarget(key) !== null,
		key,
		label: `#${key}`,
	}));
}

/** Legacy rand_color(): random 6-digit hex. */
export const randomColor = () =>
	`#${randomInt(0, 0x1_00_00_00).toString(16).padStart(6, "0")}`;

export interface DiscordEmbedInput {
	color: string;
	message: string;
	thumbnail?: string;
	title: string;
	url?: string;
}

export function buildEmbed(input: DiscordEmbedInput) {
	return {
		color: Number.parseInt(input.color.replace("#", ""), 16),
		description: input.message,
		title: input.title,
		...(input.url ? { url: input.url } : {}),
		...(input.thumbnail ? { thumbnail: { url: input.thumbnail } } : {}),
	};
}

/** Nobody knows if Discord took the post: sending it again may double it. */
export const DISCORD_UNCLEAR = "DISCORD_UNCLEAR";

/**
 * Posts an embed to `channel`. Without an answer from Discord (or a 504) it
 * throws 503 DISCORD_UNCLEAR: the post may be out (#4267).
 */
export async function postAnnouncement(
	channel: DiscordChannel,
	input: DiscordEmbedInput,
	deps?: PlaceDeps
): Promise<void> {
	const answer = await sendToPlace(
		channel,
		`admin.discord.${channel}`,
		{ allowed_mentions: { parse: [] }, embeds: [buildEmbed(input)] },
		deps
	);
	if (!answer) {
		throw new AdminError(
			503,
			"DISCORD_NOT_CONFIGURED",
			`Posts to #${channel} are not set up`
		);
	}
	if (answer.status === null || answer.status === 504) {
		throw new AdminError(
			503,
			DISCORD_UNCLEAR,
			`Discord did not answer. The post may already be out: look in #${channel} before you post it again.`
		);
	}
	if (!answer.ok) {
		throw new AdminError(
			502,
			"DISCORD_ERROR",
			`Discord rejected the message (${answer.status})`
		);
	}
}
