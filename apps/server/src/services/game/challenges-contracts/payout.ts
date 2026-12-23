// Paying the rewards of a finished challenge or pack: from the reward kernel,
// or out of the items a host gave for their event campaign (#1496,
// services/item-rewards/campaign.ts). A pot that has run out pays nothing,
// never a part of a share, and the player is told.
import type { mongoose } from "@hype/db";

import { logEvent } from "../../../lib/request-log";
import { notify } from "../../core/notifications";
import type { HoldRef } from "../../inventory/holds";
import { payFromPot } from "../../item-rewards/pot";
import type { EventCtx } from "../core/registry";
import {
	grantResolved,
	type NoticeReward,
	noticeReward,
	type RewardRow,
	resolveRewards,
} from "./rewards";

type Id = mongoose.Types.ObjectId;

const XP_REASON = "challenge";

export interface PayoutHow {
	/** What was finished, for the message that nothing was left. */
	name: string;
	/** The items the host gave; null: the rewards are from titan.tf. */
	pot: HoldRef | null;
	reason: string;
}

/** Pay `rows` to one player; returns the rewards they got, for the notice. */
export async function payRewards(
	ctx: EventCtx,
	player: { steamId: string | null; userId: Id },
	rows: readonly RewardRow[],
	{ name, pot, reason }: PayoutHow
): Promise<NoticeReward[]> {
	const rewards = await resolveRewards(rows, ctx.session);
	if (!pot) {
		const { skipped } = await grantResolved(ctx, player.userId, rewards, {
			reason,
			xpReason: XP_REASON,
		});
		return rewards
			.filter((r) => !skipped.includes(r.view.label))
			.map(noticeReward);
	}
	if (rows.length === 0) {
		return [];
	}
	const copies = await payFromPot(pot, rows, player, ctx.session);
	if (copies === null) {
		await notify(
			{
				message: `You finished "${name}", but none of its reward items are left.`,
				recipientId: player.userId,
				title: "No reward items left",
				type: "event.items_gone",
			},
			ctx.session
		);
		return [];
	}
	if (player.steamId) {
		ctx.touch(player.steamId, "inventory");
	}
	ctx.audit({ eventCampaignPaidItems: copies });
	ctx.afterCommit(() =>
		logEvent("info", {
			action: "event_campaigns.items_paid",
			campaign: { copies, pot: String(pot.refId), type: pot.refType },
		})
	);
	return rewards.map(noticeReward);
}
