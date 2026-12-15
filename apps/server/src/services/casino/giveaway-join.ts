// Entering a user-hosted giveaway (legacy join_giveaway.php). Hosting, the
// draw and the reads are in ./giveaway.ts.
import { GiveawayEntryModel, GiveawayModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { assertNotBanned } from "../core/bans";
import { CasinoError, isDuplicateKey } from "./errors";
import { invalidateGiveawayList, resolveGiveaway } from "./giveaway";

/**
 * join_giveaway.php: one entry per user, not your own, respects max entries;
 * reaching the cap draws immediately. Entry, counter and draw are atomic so the
 * cap cannot be exceeded and the draw cannot happen twice.
 */
export function joinGiveaway(
	user: { id: string; steamId?: string | null },
	giveawayId: string
) {
	return withTransaction(async (session) => {
		const g = await GiveawayModel.findOne(
			{ _id: giveawayId },
			{ endsAt: 1, hostId: 1, hostSteamId: 1, maxEntries: 1, status: 1 },
			{ session }
		).lean();
		if (!g) {
			throw new CasinoError(404, "NOT_FOUND", "Giveaway not found.");
		}
		if (g.status !== "active" || g.endsAt.getTime() <= Date.now()) {
			throw new CasinoError(409, "ENDED", "This giveaway has already ended.");
		}
		if (String(g.hostId) === user.id) {
			throw new CasinoError(403, "OWN", "You cannot join your own giveaway.");
		}
		// The prize of a banned host stays where it is: nobody enters after
		// the ban (../core/bans.ts).
		await assertNotBanned(
			{ steamId: user.steamId, userId: user.id },
			[{ steamId: g.hostSteamId, userId: g.hostId }],
			new Date(),
			session
		);
		try {
			await GiveawayEntryModel.create(
				[{ giveawayId: g._id, steamId: user.steamId, userId: user.id }],
				{ session }
			);
		} catch (error) {
			if (isDuplicateKey(error)) {
				throw CasinoError.wrap(
					error,
					409,
					"ENTERED",
					"You have already entered this giveaway."
				);
			}
			throw error;
		}
		const updated = await GiveawayModel.findOneAndUpdate(
			{
				_id: g._id,
				$or: [
					{ maxEntries: 0 },
					{ $expr: { $lt: ["$entryCount", "$maxEntries"] } },
				],
				status: "active",
			},
			{ $inc: { entryCount: 1 } },
			{ returnDocument: "after", session }
		).lean();
		if (!updated) {
			throw new CasinoError(409, "ENDED", "This giveaway is full.");
		}
		let drawn: Awaited<ReturnType<typeof resolveGiveaway>> = null;
		if (updated.maxEntries !== 0 && updated.entryCount >= updated.maxEntries) {
			drawn = await resolveGiveaway(g._id, session);
		}
		return {
			drawn: Boolean(drawn),
			entryCount: updated.entryCount,
			won: drawn?.winnerId === user.id,
		};
	}).finally(invalidateGiveawayList);
}
