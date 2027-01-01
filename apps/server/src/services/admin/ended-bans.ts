// A timed ban that ended on its own (#3647). The ban is copied onto the user
// (`banned`, `banReason`, `banExpires`), and only a lift or a new Steam sign-in
// cleared that copy. A banned player keeps their session, so there may be no
// new sign-in: chat, the in-game pages and pushes went on refusing them.
// Those read the end date now; this clears the copy itself, for the lists
// that filter on `banned`.
import { type mongoose, UserModel } from "@hype/db";
import { longestActiveBan, raiseUserBan } from "@hype/db/lib/bans";

import { forgetBanLockouts } from "../../lib/ban-gate";
import { checkRolesOfUser } from "../discord-bot/role-nudge";

/** Users handled per run; the rest follow in the next one. */
const BATCH = 500;

/**
 * Copies whose end has passed. A permanent ban has no end date, so it never
 * matches; an account a player was moved away from (#246) stays locked.
 */
const endedFilter = (now: Date) => ({
	banExpires: { $lte: now },
	banned: true,
	movedAt: null,
});

/**
 * Clear the ended copies, or put the ban on that still runs. The write that
 * clears checks the end date again, so a ban given meanwhile stays. Returns
 * how many were cleared.
 */
export async function clearEndedBans(now = new Date()): Promise<number> {
	const users = await UserModel.find(endedFilter(now), { steamId: 1 })
		.limit(BATCH)
		.lean<{ _id: mongoose.Types.ObjectId; steamId?: string | null }[]>();
	let cleared = 0;
	for (const { _id, steamId } of users) {
		// biome-ignore lint/performance/noAwaitInLoops: a background job, one player at a time
		const ban = steamId ? await longestActiveBan(steamId, now) : null;
		if (ban) {
			const expiresAt = ban.permanent ? null : (ban.expiresAt ?? null);
			await raiseUserBan(_id, { expiresAt, reason: ban.reason }, now);
			continue;
		}
		const { modifiedCount } = await UserModel.updateOne(
			{ ...endedFilter(now), _id },
			{
				$set: {
					banExpires: null,
					banned: false,
					banReason: null,
					updatedAt: now,
				},
			}
		);
		cleared += modifiedCount;
		forgetBanLockouts(steamId);
		// A ban takes the Discord roles; its end gives them back.
		checkRolesOfUser(_id);
	}
	return cleared;
}
