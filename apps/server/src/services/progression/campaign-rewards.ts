// The rewards of a battle pass as staff read and save them: a save replaces
// the whole list, so it must know the list it replaces (#5053).
import { createHash } from "node:crypto";
import type { AdminCampaignRewardDto } from "@hype/contracts/progression";
import {
	BattlepassRewardModel,
	CampaignModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { assertNoGemPrices } from "../inventory/staff-items/gem-reward-guard";
import { campaignRewards, ProgressionAdminError } from "./admin";

/** Most rewards that the staff log names. */
const LOGGED_REWARDS = 50;

/** Every save writes new rows, so a list saved again is another version. */
const versionOf = (rows: readonly { id: string; level: number }[]) =>
	createHash("sha256")
		.update(
			rows
				.map(({ id, level }) => `${id}:${level}`)
				.sort()
				.join()
		)
		.digest("hex");

export async function campaignRewardList(
	campaignId: string
): Promise<{ items: AdminCampaignRewardDto[]; version: string }> {
	const items = await campaignRewards(campaignId);
	return { items, version: versionOf(items) };
}

async function readRows(campaignId: string, session: mongoose.ClientSession) {
	const rows = await BattlepassRewardModel.find(
		{ campaignId },
		{ itemId: 1, level: 1, returned: 1 }
	)
		.session(session)
		.lean();
	return rows.map((row) => ({
		id: String(row._id),
		itemId: String(row.itemId),
		level: row.level,
		returned: row.returned === true,
	}));
}

/**
 * The rewards that are replaced. Throws 409 REWARDS_CHANGED when they are not
 * those of `version`. It writes the campaign first: of two saves at once the
 * second waits for the first (a write conflict is retried) and then finds its
 * rewards, as with the tasks of a contract (./contract-templates, #4264).
 */
async function rowsOfVersion(
	campaignId: string,
	version: string,
	session: mongoose.ClientSession
) {
	await CampaignModel.updateOne(
		{ _id: campaignId },
		{ $inc: { __v: 1 } },
		{ session }
	);
	const rows = await readRows(campaignId, session);
	if (versionOf(rows) !== version) {
		throw new ProgressionAdminError(
			409,
			"REWARDS_CHANGED",
			"The rewards were changed after you opened them. Your changes were not saved. Load the new list and save again."
		);
	}
	return rows;
}

/** A pass that is on takes the players' XP, so its track is never empty. */
async function assertPassIsOff(
	campaignId: string,
	session: mongoose.ClientSession
): Promise<void> {
	const on = await CampaignModel.exists({
		_id: campaignId,
		enabled: { $ne: false },
	}).session(session);
	if (on) {
		throw new ProgressionAdminError(
			409,
			"PASS_NEEDS_REWARDS",
			"This battle pass is on, so it needs a reward. Switch it off to empty it."
		);
	}
}

/** Replaces the whole reward track, if it is still the one of `version`. */
export async function replaceCampaignRewards(
	campaignId: string,
	{
		rewards,
		version,
	}: { rewards: { itemId: string; level: number }[]; version: string },
	actor: StaffActor
): Promise<{ count: number; version: string }> {
	const campaign = await CampaignModel.findById(campaignId, {
		name: 1,
	}).lean<{ name?: string }>();
	if (!campaign) {
		throw new ProgressionAdminError(404, "NOT_FOUND", "Campaign not found");
	}
	const itemIds = [...new Set(rewards.map((r) => r.itemId))];
	const found = await StoreItemModel.countDocuments({ _id: { $in: itemIds } });
	if (found !== itemIds.length) {
		throw new ProgressionAdminError(
			400,
			"BAD_REQUEST",
			"Unknown item in rewards"
		);
	}
	return await withTransaction(async (session) => {
		const before = await rowsOfVersion(campaignId, version, session);
		if (rewards.length === 0) {
			await assertPassIsOff(campaignId, session);
		}
		await assertNoGemPrices(itemIds, session);
		await BattlepassRewardModel.deleteMany({ campaignId }, { session });
		if (rewards.length > 0) {
			// An item that came back stays one that some players have (#5054).
			const returned = new Set(
				before.filter((row) => row.returned).map((row) => row.itemId)
			);
			await BattlepassRewardModel.insertMany(
				rewards.map(({ itemId, level }) => ({
					campaignId,
					itemId,
					level,
					...(returned.has(itemId.toLowerCase()) ? { returned: true } : {}),
				})),
				{ session }
			);
		}
		const levels = rewards
			.map((r) => `L${r.level}:${r.itemId}`)
			.slice(0, LOGGED_REWARDS)
			.join(", ");
		const more = rewards.length > LOGGED_REWARDS ? ", …" : "";
		await logStaffAction(
			actor,
			`replaced the reward track of campaign "${campaign.name ?? campaignId}" (${campaignId}): ${before.length} → ${rewards.length} rewards${levels ? ` [${levels}${more}]` : ""}`,
			{ session }
		);
		return {
			count: rewards.length,
			version: versionOf(await readRows(campaignId, session)),
		};
	});
}
