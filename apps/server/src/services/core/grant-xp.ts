// XP for the arcade games (Titan Farm harvests, Fort Fortune maps): the
// profile's score, raised inside the caller's transaction and written to the
// XP ledger with what caused it. A game event also reports it to the game API
// (server budget and hot snapshot values).
import { type mongoose, ProfileModel } from "@hype/db";

import { levelProgress } from "./level";
import { recordXpEntry, type XpLedgerLine } from "./xp-ledger";

export interface XpGameHooks {
	budget: (field: "xpOut", n: number) => void;
	hot: (path: string, value: number) => void;
}

/** Adds `xp` to the profile's score. False when the user has no profile. */
export async function grantProfileXp(
	userId: mongoose.Types.ObjectId,
	xp: number,
	line: XpLedgerLine,
	session: mongoose.ClientSession,
	game?: XpGameHooks
): Promise<boolean> {
	const after = await ProfileModel.findOneAndUpdate(
		{ userId },
		{ $inc: { score: xp } },
		{ projection: { score: 1 }, returnDocument: "after", session }
	).lean<{ score: number }>();
	if (!after) {
		return false;
	}
	await recordXpEntry(userId, xp, after.score, line, session);
	if (game) {
		const level = levelProgress(after.score);
		game.budget("xpOut", xp);
		game.hot("profile.score", after.score);
		game.hot("profile.level", level.level);
		game.hot("profile.levelProgress", level.progress);
	}
	return true;
}
