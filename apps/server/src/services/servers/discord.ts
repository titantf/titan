// Minimal Discord webhook client (legacy DiscordClient). Webhook URLs live in
// ServersConfig (admin-editable, never sent to browsers).
import type { AutoSeedRules } from "@hype/contracts/auto-seed";
import { REFERRAL_CLAIM_DAYS_DEFAULT } from "@hype/contracts/referral-claim";
import { WEEKLY_DROPS_DEFAULT } from "@hype/contracts/weekly-drops";
import { SERVERS_CONFIG_KEY, ServersConfigModel } from "@hype/db";

import { postJsonWebhook } from "../../lib/webhook";
import { parseWelcomeBoostRules } from "../welcome-boost/rules";
import { parseAutoSeedRules } from "./auto-seed/rules";

export interface DiscordEmbed {
	color?: number;
	description?: string;
	thumbnail?: { url: string };
	title?: string;
	url?: string;
}

export interface DiscordMessage {
	allowed_mentions?: { roles?: string[]; parse?: string[] };
	content?: string;
	embeds?: DiscordEmbed[];
}

const WEBHOOK_RE =
	/^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;

const TRAILING_SLASH_RE = /\/$/;

export const isDiscordWebhookUrl = (url: string) => WEBHOOK_RE.test(url);

export const hexColor = (hex: string) =>
	Number.parseInt(hex.replace("#", ""), 16);

/**
 * POST to a Discord webhook. Returns false (never throws) on failure; failures
 * are logged as `webhook.failed` with `target`.
 */
export function postWebhook(
	url: string,
	message: DiscordMessage,
	fetchImpl: typeof fetch = fetch,
	target = "servers.discord"
): Promise<boolean> {
	if (!isDiscordWebhookUrl(url)) {
		return Promise.resolve(false);
	}
	return postJsonWebhook(target, url, message, { fetchImpl });
}

export type ServersConfigView = Awaited<ReturnType<typeof getServersConfig>>;

/** Config singleton including the (select: false) webhook URLs. Server-side only. */
export async function getServersConfig() {
	const doc = await ServersConfigModel.findOneAndUpdate(
		{ key: SERVERS_CONFIG_KEY },
		{ $setOnInsert: { key: SERVERS_CONFIG_KEY } },
		{ returnDocument: "after", upsert: true }
	)
		.select("+seedWebhookUrl +mapRequestWebhookUrl")
		.lean();
	const autoSeed: AutoSeedRules = parseAutoSeedRules(doc?.autoSeed);
	return {
		autoSeed,
		fastDlBaseUrl: doc?.fastDlBaseUrl ?? "",
		mapRequestWebhookUrl: doc?.mapRequestWebhookUrl ?? "",
		playerAlertAbove: doc?.playerAlertAbove ?? 0,
		referralClaimDays: doc?.referralClaimDays ?? REFERRAL_CLAIM_DAYS_DEFAULT,
		seedRoleId: doc?.seedRoleId ?? "",
		seedWebhookUrl: doc?.seedWebhookUrl ?? "",
		siteUrl: (doc?.siteUrl ?? "").replace(TRAILING_SLASH_RE, ""),
		weeklyDrops: doc?.weeklyDrops ?? WEEKLY_DROPS_DEFAULT,
		welcomeBoost: parseWelcomeBoostRules(doc?.welcomeBoost),
	};
}
