// Entering a user-hosted giveaway (legacy join_giveaway.php). Hosting and the
// draw are in ./giveaway.ts.
import { formatSpan } from "@hype/contracts/contract-time";
import {
	countsForGuild,
	NEW_MEMBER_WAIT_MS,
} from "@hype/contracts/guilds-rules";
import { GiveawayEntryModel, GiveawayModel, WITH_GUILD_ONLY } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { assertMayTrade } from "../core/trade-bans";
import { claimMembership, type Membership } from "../guilds/claim";
import { CasinoError, isDuplicateKey } from "./errors";
import { resolveGiveaway } from "./giveaway";
import { invalidateGiveawayList } from "./giveaway-reads";
import { giveawayLock } from "./giveaway-return";
import { giversOf } from "./guild-pool";
import type { Session } from "./types";

/** The first 24 hours in a guild give no entry, as they give no guild XP. */
function assertLongEnough({ joinedAt }: Membership): void {
	const now = Date.now();
	if (!countsForGuild(joinedAt.getTime(), now)) {
		const wait = joinedAt.getTime() + NEW_MEMBER_WAIT_MS - now;
		throw new CasinoError(
			403,
			"GUILD_WAIT",
			`You can enter once you have been in the guild for 24 hours. That is in ${formatSpan(wait)}.`
		);
	}
}

interface Entrant {
	id: string;
	steamId?: string | null;
}

/** The giveaway, when this player may enter it now; it throws when not. */
async function joinable(user: Entrant, giveawayId: string, session: Session) {
	const g = await GiveawayModel.findOne(
		{ _id: giveawayId },
		{
			endsAt: 1,
			fromPool: 1,
			guildId: 1,
			guildOnly: 1,
			hostId: 1,
			hostSteamId: 1,
			maxEntries: 1,
			status: 1,
		},
		{ session, ...WITH_GUILD_ONLY }
	).lean();
	const membership =
		g?.guildOnly && g.guildId
			? await claimMembership(user.id, session, g.guildId)
			: null;
	if (!g || (g.guildOnly && !membership)) {
		throw new CasinoError(404, "NOT_FOUND", "Giveaway not found.");
	}
	if (g.status !== "active" || g.endsAt.getTime() <= Date.now()) {
		throw new CasinoError(409, "ENDED", "This giveaway has already ended.");
	}
	if (String(g.hostId) === user.id) {
		throw new CasinoError(403, "OWN", "You cannot join your own giveaway.");
	}
	if (membership) {
		assertLongEnough(membership);
	}
	// The prize of a banned host stays where it is: nobody enters after
	// the ban (../core/bans.ts, ../core/trade-bans.ts). So does what a banned
	// member put in the prize pool (#6339).
	const givers = g.fromPool ? await giversOf(giveawayLock(g), session) : [];
	await assertMayTrade(
		{ steamId: user.steamId, userId: user.id },
		[{ steamId: g.hostSteamId, userId: g.hostId }, ...givers],
		new Date(),
		session
	);
	return g;
}

/** The entry row: a second one of the same player is refused. */
async function addEntry(
	user: Entrant,
	g: Awaited<ReturnType<typeof joinable>>,
	session: Session
): Promise<void> {
	try {
		await GiveawayEntryModel.create(
			[
				{
					giveawayId: g._id,
					...(g.guildOnly ? { guildOnly: true } : {}),
					steamId: user.steamId,
					userId: user.id,
				},
			],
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
}

/**
 * join_giveaway.php: one entry per user, not your own, respects max entries;
 * reaching the cap draws immediately. Entry, counter and draw are atomic so the
 * cap cannot be exceeded and the draw cannot happen twice. A guild-only one
 * (#6337) does not exist for anyone outside the guild, staff included.
 */
export function joinGiveaway(user: Entrant, giveawayId: string) {
	return withTransaction(async (session) => {
		const g = await joinable(user, giveawayId, session);
		await addEntry(user, g, session);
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
