// server-admin: tell staff about bans issued in their name (§9.3 item 7), so a
// forged actor (stolen server token) is noticed: a website notification inside
// the event transaction, and an optional Discord webhook after commit.
//
// Env (optional, read at call time; never committed):
//   GAME_ADMIN_DISCORD_WEBHOOK — Discord webhook URL of the staff/admin channel.
import type { mongoose } from "@hype/db";
import { NotificationModel } from "@hype/db";
import { ENV } from "../../../env.server";
import { postJsonWebhook } from "../../../lib/webhook";

const WEBHOOK_RE =
	/^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/u;

export function adminWebhookUrl(): string | null {
	const value = ENV.GAME_ADMIN_DISCORD_WEBHOOK?.trim();
	return value && WEBHOOK_RE.test(value) ? value : null;
}

export interface ActorNotice {
	actorId: mongoose.Types.ObjectId;
	message: string;
	payload: Record<string, unknown>;
	session: mongoose.ClientSession;
	title: string;
	type: string;
}

/** Website notification to the actor (joins the event transaction). */
export async function notifyActor(input: ActorNotice): Promise<void> {
	await NotificationModel.create(
		[
			{
				category: "team",
				message: input.message,
				payload: input.payload,
				recipientId: input.actorId,
				title: input.title,
				type: input.type,
			},
		],
		{ session: input.session }
	);
}

/** Post a plain staff-channel message. Best effort: never throws. */
export async function postAdminDiscord(
	title: string,
	description: string,
	fetchImpl: typeof fetch = fetch
): Promise<boolean> {
	const url = adminWebhookUrl();
	if (!url) {
		return false;
	}
	return await postJsonWebhook(
		"game.admin.discord",
		url,
		{
			allowed_mentions: { parse: [] },
			embeds: [{ color: 0xe5_48_4d, description, title }],
		},
		{ fetchImpl }
	);
}
