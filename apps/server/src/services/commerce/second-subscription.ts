// A player who pays for Titan+ twice: two card subscriptions that both renew
// (#5890). ./checkout and ./open-plus-page keep it from happening, but Polar
// cannot close a payment page, so it still can. Staff hear of it in the staff
// tickets channel (the "tickets" feed, like ./payment-outcome), once per pair,
// and refund and cancel one by hand: nothing is done at Polar from here.
//
// Looked for after the subscription's own transaction committed: two that start
// together would not see each other inside theirs. The hourly job
// commerce-recover-card-orders posts what a restart kept from being posted.
import { PlusSubscriptionModel } from "@hype/db";

import { ENV } from "../../env.server";
import { logEvent } from "../../lib/request-log";
import { cardMessage } from "../discord-feeds/card";
import {
	type PostDeps,
	type PostResult,
	postToFeed,
} from "../discord-feeds/post";
import { payingSubscription } from "./staff-perk";

const ALERT_COLOR = 0xff_3b_30;

/** Posts the alert, once per set of subscriptions. Nothing about the player. */
function postAlert(ids: string[], deps: PostDeps): Promise<PostResult> {
	const sorted = [...ids].sort();
	return postToFeed(
		"tickets",
		`second-subscription:${sorted.join("+")}`,
		cardMessage({
			color: ALERT_COLOR,
			description: [
				...sorted.map((id) => `Polar subscription: \`${id}\``),
				"One player pays for all of these every month. Keep one; refund and cancel the rest in Polar.",
			].join("\n"),
			title: "Titan+ paid twice",
		}),
		{},
		deps
	);
}

/** Tells staff when this player has more than one; null when not. */
export async function postSecondSubscription(
	userId: string,
	deps: PostDeps = {}
): Promise<PostResult | null> {
	const rows = await PlusSubscriptionModel.find(
		{ ...payingSubscription(), userId },
		{ polarSubscriptionId: 1 }
	).lean<{ polarSubscriptionId: string }[]>();
	if (rows.length < 2) {
		return null;
	}
	const ids = rows.map((row) => row.polarSubscriptionId);
	return await postAlert(ids, deps);
}

/** Fire and forget: the webhook never waits for, or fails with, Discord. */
export function alertSecondSubscription(userId: string): void {
	if (ENV.NODE_ENV === "test") {
		return;
	}
	postSecondSubscription(userId).catch((error: unknown) => {
		logEvent("warn", { action: "plus.second.alert.not-sent" }, error);
	});
}

/**
 * Post the alert of every player with more than one; those already in the
 * channel are skipped. Returns how many were new.
 */
export async function postSecondSubscriptions(
	deps: PostDeps = {}
): Promise<number> {
	const players = await PlusSubscriptionModel.aggregate<{ ids: string[] }>([
		{ $match: payingSubscription() },
		{ $group: { _id: "$userId", ids: { $push: "$polarSubscriptionId" } } },
		{ $match: { "ids.1": { $exists: true } } },
	]);
	let posted = 0;
	for (const { ids } of players) {
		// biome-ignore lint/performance/noAwaitInLoops: Discord limits posts per channel; send one at a time
		const result = await postAlert(ids, deps);
		if (result === "sent" || result === "queued") {
			posted += 1;
		}
	}
	return posted;
}
