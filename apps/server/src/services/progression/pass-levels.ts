// Where a reward goes on a battle pass. Rewards are given at a level-up only
// (../game/quests-law/battlepass.ts), so a player who is past a level never
// gets what is put on it later (#5054).
import {
	BattlepassProgressModel,
	BattlepassRewardModel,
	type mongoose,
} from "@hype/db";

/** The highest level any player reached on the pass, 0 before the first. */
export async function reachedLevel(
	campaignId: mongoose.Types.ObjectId,
	session: mongoose.ClientSession
): Promise<number> {
	const top = await BattlepassProgressModel.findOne(
		{ campaignId },
		{ level: 1 }
	)
		.sort({ level: -1 })
		.session(session)
		.lean<{ level?: number }>();
	return top?.level ?? 0;
}

/** The first level behind the last reward and behind every player. */
export async function endOfPass(
	campaignId: mongoose.Types.ObjectId,
	session: mongoose.ClientSession
): Promise<number> {
	const last = await BattlepassRewardModel.findOne({ campaignId }, { level: 1 })
		.sort({ level: -1 })
		.session(session)
		.lean<{ level?: number }>();
	return (
		Math.max(last?.level ?? 0, await reachedLevel(campaignId, session)) + 1
	);
}
