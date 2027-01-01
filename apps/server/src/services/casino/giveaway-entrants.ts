// Who is still in a draw: the entries of a giveaway (./giveaway.ts) and the
// tickets of a lottery (./lottery.ts).
import { GiveawayEntryModel, LotteryTicketModel, ProfileModel } from "@hype/db";

import type { BanParty } from "../core/bans";
import { transferBlocked } from "../market/transfer-guard";
import { entriesOutsideGuild } from "./giveaway-members";
import type { GiveawayDoc, ObjectId, Session } from "./types";

/**
 * Which of `players` win nothing: banned, with a trade ban, or gone. Nothing
 * reaches a banned account, and nobody can open one that was deleted.
 */
async function cannotWin(
	players: BanParty[],
	now: Date,
	session: Session
): Promise<boolean[]> {
	const blocked = await transferBlocked(players, now, session);
	const profiles = await ProfileModel.find(
		{ userId: { $in: players.map((player) => player.userId) } },
		{ userId: 1 },
		{ session }
	).lean<{ userId: ObjectId }[]>();
	const here = new Set(profiles.map((profile) => String(profile.userId)));
	return players.map(
		(player, i) => Boolean(blocked[i]) || !here.has(String(player.userId))
	);
}

/**
 * Entries of players who were banned, got a trade ban or deleted their account
 * after they entered leave the draw, so none of them wins. A host banned since
 * still gives the prize: the players entered for it in good faith. A
 * guild-only giveaway also leaves out whoever is not in the guild any more.
 */
export async function dropEntrantsWhoCannotWin(
	giveaway: Pick<GiveawayDoc, "_id" | "guildId" | "guildOnly">,
	now: Date,
	session: Session
): Promise<void> {
	const entries = await GiveawayEntryModel.find(
		{ giveawayId: giveaway._id },
		{ createdAt: 1, steamId: 1, userId: 1 },
		{ session }
	).lean<
		{
			_id: ObjectId;
			createdAt: Date;
			steamId?: string | null;
			userId: ObjectId;
		}[]
	>();
	if (entries.length === 0) {
		return;
	}
	const blocked = await cannotWin(entries, now, session);
	const gone =
		giveaway.guildOnly && giveaway.guildId
			? await entriesOutsideGuild(entries, giveaway.guildId, session)
			: [];
	const out = [...entries.filter((_, i) => blocked[i]), ...gone];
	if (out.length > 0) {
		await GiveawayEntryModel.deleteMany(
			{ _id: { $in: out.map((entry) => entry._id) } },
			{ session }
		);
	}
}

/**
 * The same for the tickets of a lottery. It runs before the tickets are
 * counted, so the winning index and its proof use the ones that are left.
 */
export async function dropTicketsThatCannotWin(
	lotteryId: ObjectId,
	now: Date,
	session: Session
): Promise<void> {
	const owners = await LotteryTicketModel.aggregate<{
		_id: ObjectId;
		steamId: string | null;
	}>([
		{ $match: { lotteryId } },
		{ $group: { _id: "$userId", steamId: { $first: "$steamId" } } },
	]).session(session);
	if (owners.length === 0) {
		return;
	}
	const players = owners.map(({ _id, steamId }) => ({ steamId, userId: _id }));
	const blocked = await cannotWin(players, now, session);
	const out = players.filter((_, i) => blocked[i]);
	if (out.length > 0) {
		await LotteryTicketModel.deleteMany(
			{ lotteryId, userId: { $in: out.map((player) => player.userId) } },
			{ session }
		);
	}
}
