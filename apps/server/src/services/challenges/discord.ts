// Discord announcements for community challenges. Legacy hardcoded the
// webhook URL in source; here it comes from the optional
// DISCORD_CHALLENGES_WEBHOOK_URL environment variable (no-op when unset).
import { ENV } from "../../env.server";
import { absoluteSiteUrl } from "../../lib/site";
import { postJsonWebhook } from "../../lib/webhook";
import { isFlagEnabled } from "../core/flags";

const EMBED_COLOR = 0xcf_73_36; // legacy #cf7336
const SITE_URL = absoluteSiteUrl("/challenges");

export interface DiscordEmbed {
	description: string;
	thumbnail?: string;
	title: string;
}

/**
 * Best effort: never throws (announcements must not fail a job). Nothing is
 * posted while the `challenges` flag is off: the page it links to is hidden.
 */
export async function announce(embed: DiscordEmbed): Promise<boolean> {
	const url = ENV.DISCORD_CHALLENGES_WEBHOOK_URL;
	if (!url) {
		return false;
	}
	try {
		if (!(await isFlagEnabled("challenges"))) {
			return false;
		}
	} catch {
		return false;
	}
	return await postJsonWebhook("challenges.discord", url, {
		embeds: [
			{
				color: EMBED_COLOR,
				description: embed.description,
				thumbnail: embed.thumbnail ? { url: embed.thumbnail } : undefined,
				title: embed.title,
				url: SITE_URL,
			},
		],
	});
}
