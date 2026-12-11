// Discord announcements (legacy discord.php, external/admin/discord.php and
// discord_api.php). Webhook URLs are server-side config (legacy exposed them in
// the HTML and posted to whatever URL the client sent → SSRF); the client only
// picks a channel key.
//
// Env (optional, read at call time):
//   DISCORD_WEBHOOK_NEWS     — "Heavy (#news)"
//   DISCORD_WEBHOOK_RULES    — "Spy (#rules)"
//   DISCORD_WEBHOOK_UPDATES  — "Soldier (#updates)" (also used by the API endpoint)
//   DISCORD_API_KEY          — Bearer key for POST /api/admin/discord/updates

import { randomInt } from "@hype/db/lib/fair";
import { ENV } from "../../env.server";

import { AdminError } from "./errors";

export const DISCORD_CHANNELS = {
	news: { env: "DISCORD_WEBHOOK_NEWS", label: "Heavy (#news)" },
	rules: { env: "DISCORD_WEBHOOK_RULES", label: "Spy (#rules)" },
	updates: { env: "DISCORD_WEBHOOK_UPDATES", label: "Soldier (#updates)" },
} as const;
export type DiscordChannel = keyof typeof DISCORD_CHANNELS;
export const DISCORD_CHANNEL_KEYS = Object.keys(
	DISCORD_CHANNELS
) as DiscordChannel[];

const WEBHOOK_RE =
	/^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/u;

export function webhookUrl(channel: DiscordChannel): string | null {
	const value = ENV[DISCORD_CHANNELS[channel].env]?.trim();
	return value && WEBHOOK_RE.test(value) ? value : null;
}

export function listChannels() {
	return DISCORD_CHANNEL_KEYS.map((key) => ({
		configured: webhookUrl(key) !== null,
		key,
		label: DISCORD_CHANNELS[key].label,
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

/** POST an embed to the configured webhook of `channel`. */
export async function postAnnouncement(
	channel: DiscordChannel,
	input: DiscordEmbedInput,
	fetchImpl: typeof fetch = fetch
): Promise<void> {
	const url = webhookUrl(channel);
	if (!url) {
		throw new AdminError(
			503,
			"DISCORD_NOT_CONFIGURED",
			`No webhook configured for ${DISCORD_CHANNELS[channel].label}`
		);
	}
	const res = await fetchImpl(url, {
		body: JSON.stringify({
			allowed_mentions: { parse: [] },
			embeds: [buildEmbed(input)],
		}),
		headers: { "content-type": "application/json" },
		method: "POST",
		signal: AbortSignal.timeout(10_000),
	});
	if (!res.ok) {
		throw new AdminError(
			502,
			"DISCORD_ERROR",
			`Discord rejected the message (${res.status})`
		);
	}
}
