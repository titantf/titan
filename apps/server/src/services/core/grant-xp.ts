// XP outside the reward kernel (Titan Farm harvests, Fort Fortune maps, Daily
// Games, legends tiers, season rewards, the collection book, finished
// artworks): career XP inside the caller's transaction, written to the XP
// ledger with what caused it. A level it reaches pays its credits and its
// chest like any other. A game event also reports it to the game API (server
// budget and hot snapshot values).
import { mongoose } from "@hype/db";

import type { EventCtx } from "../game/core/registry";
import { payLevelUps } from "../game/core/rewards";
import { siteCtxIn } from "../game/core/site-ctx";
import {
	type CareerXp,
	careerHotValues,
	MILLI_XP,
	raiseCareerXp,
} from "./career-xp";
import type { XpLedgerLine } from "./xp-ledger";

export interface XpGameHooks {
	budget: (field: "xpOut", n: number) => void;
	/** The game event the XP came in on. */
	event: EventCtx;
	hot: (path: string, value: number) => void;
}

/**
 * The credits and the chest of every level the XP reached. The next grant
 * counts from the new score, so a level that is not paid here never is.
 */
async function payLevels(
	userId: mongoose.Types.ObjectId,
	{ from, level }: CareerXp,
	{ reason, ref }: XpLedgerLine,
	session: mongoose.ClientSession,
	event?: EventCtx
): Promise<void> {
	const ctx =
		event ??
		(await siteCtxIn(
			{
				ledgerRef: ref
					? {
							id: new mongoose.Types.ObjectId(String(ref.id)),
							type: ref.type,
						}
					: { id: userId, type: "User" },
				// What gave the XP: levels from the arcade and the farm get no bonus
				// credits (../game/core/play-credits.ts).
				type: `site.${reason}`,
				userId,
			},
			session
		));
	if (!ctx?.steamId) {
		return;
	}
	ctx.budget("levelUps", level - from);
	ctx.notice(ctx.steamId, "economy.levelUp", { from, level });
	await payLevelUps(ctx, {
		from,
		rebirths: ctx.profile?.rebirth?.count ?? 0,
		steamId: ctx.steamId,
		to: level,
		userId,
	});
}

/**
 * Adds `xp`, times the player's rebirth boost, to the profile's score. Returns
 * the XP added, null when the user has no profile.
 */
export async function grantProfileXp(
	userId: mongoose.Types.ObjectId,
	xp: number,
	line: XpLedgerLine,
	session: mongoose.ClientSession,
	game?: XpGameHooks
): Promise<number | null> {
	const career = await raiseCareerXp({
		line,
		milliXp: xp * MILLI_XP,
		session,
		userId,
	});
	if (!career) {
		return null;
	}
	if (game) {
		game.budget("xpOut", career.xp);
		for (const [path, value] of careerHotValues(career)) {
			game.hot(path, value);
		}
	}
	if (career.level > career.from) {
		await payLevels(userId, career, line, session, game?.event);
	}
	return career.xp;
}
