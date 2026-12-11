// Minimal Discord webhook client for event / raid announcements.
// Legacy hardcoded webhook URLs in source; they now come from the environment:
//   DISCORD_EVENTS_WEBHOOK_URL — events channel (live / hourly / daily / new event)
//   DISCORD_RAIDS_WEBHOOK_URL  — daily raid channel (falls back to the events one)
// When unset, posting is a no-op (returns false) so jobs still run in dev.
import { ENV } from "../../env.server";
import { SITE_ORIGIN } from "../../lib/site";

export interface DiscordEmbed {
	color?: number;
	description?: string;
	thumbnail?: { url: string };
	title?: string;
	url?: string;
}

export interface DiscordMessage {
	content?: string;
	embeds?: DiscordEmbed[];
}

const DISCORD_WEBHOOK_RE =
	/^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/u;

export function eventsWebhookUrl(): string | null {
	const url = ENV.DISCORD_EVENTS_WEBHOOK_URL?.trim();
	return url && DISCORD_WEBHOOK_RE.test(url) ? url : null;
}

export function raidsWebhookUrl(): string | null {
	const url = ENV.DISCORD_RAIDS_WEBHOOK_URL?.trim();
	return url && DISCORD_WEBHOOK_RE.test(url) ? url : eventsWebhookUrl();
}

/** Public site origin used in links (BETTER_AUTH_URL is the web origin). */
export function siteUrl(): string {
	return SITE_ORIGIN;
}

/** Hex "#727b98" → 0x727b98. */
export const hexColor = (hex: string): number =>
	Number.parseInt(hex.replace("#", ""), 16);

type Fetcher = (input: string, init: RequestInit) => Promise<Response>;

/** POST one or more messages to a webhook (sequentially, like legacy). */
export async function sendDiscord(
	url: string | null,
	messages: DiscordMessage[],
	fetcher: Fetcher = fetch
): Promise<boolean> {
	if (!url) {
		return false;
	}
	for (const message of messages) {
		// biome-ignore lint/performance/noAwaitInLoops: Discord messages must stay ordered
		const res = await fetcher(url, {
			body: JSON.stringify({ allowed_mentions: { parse: [] }, ...message }),
			headers: { "content-type": "application/json" },
			method: "POST",
			signal: AbortSignal.timeout(10_000),
		});
		if (!res.ok) {
			throw new Error(`Discord webhook failed: HTTP ${res.status}`);
		}
	}
	return true;
}
