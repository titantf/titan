// server-admin: tell staff about bans issued in their name (§9.3 item 7), so a
// forged actor (stolen server token) is noticed: a website notification inside
// the event transaction, and an optional Discord post after commit. The post
// goes to the staff log: "staff-log" in DISCORD_FEED_CHANNELS as the titan.tf
// bot, else the webhook GAME_ADMIN_DISCORD_WEBHOOK (discord-feeds/place.ts).
import { setTimeout as sleep } from "node:timers/promises";

import { type mongoose, NotificationModel } from "@hype/db";
import { trackPost } from "../../../lib/discord-work";
import type { WebhookAnswer } from "../../../lib/webhook";
import { type PlaceDeps, sendToPlace } from "../../discord-feeds/place";
import { discordText } from "../../discord-feeds/text";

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

/** The longest title and text Discord takes in a card. */
const MAX_TITLE = 256;
const MAX_TEXT = 4096;

/** Waits before the next tries while Discord takes no posts. */
const AGAIN_AFTER_MS = [2000, 8000] as const;
/** The longest wait Discord may ask for; a post is dropped past it. */
const LONGEST_WAIT_MS = 60_000;

/**
 * Discord said that it did not take the post: too many at once, or an outage.
 * Without an answer, or with a 504, it may be in the channel already, so that
 * one is never sent again: staff read an alert once.
 */
const notTaken = ({ status }: WebhookAnswer): boolean =>
	status === 429 || (status !== null && status >= 500 && status !== 504);

/** The next tries of a post Discord did not take. True once it did. */
export async function sendAgain(
	first: WebhookAnswer,
	send: () => Promise<WebhookAnswer>,
	wait: (ms: number) => Promise<unknown> = sleep
): Promise<boolean> {
	let answer = first;
	for (const pause of AGAIN_AFTER_MS) {
		const ms = Math.max(pause, answer.retryAfterMs ?? 0);
		if (!notTaken(answer) || ms > LONGEST_WAIT_MS) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one try after the other
		await wait(ms);
		answer = await send();
	}
	return answer.ok;
}

/**
 * Post a plain staff-channel message: names, server names and reasons in it
 * show as they are written. Best effort: never throws. Answers after
 * the first try, so a game event does not wait for Discord; the next tries go
 * on in the background.
 */
export async function postAdminDiscord(
	title: string,
	description: string,
	deps?: PlaceDeps
): Promise<boolean> {
	const send = () =>
		sendToPlace(
			"staff-log",
			"game.admin.discord",
			{
				allowed_mentions: { parse: [] },
				embeds: [
					{
						color: 0xe5_48_4d,
						description: discordText(description, MAX_TEXT),
						title: discordText(title, MAX_TITLE),
					},
				],
			},
			deps
		);
	const first = await send();
	if (first && notTaken(first)) {
		trackPost(sendAgain(first, async () => (await send()) ?? first)).catch(
			() => undefined
		);
	}
	return first?.ok ?? false;
}
