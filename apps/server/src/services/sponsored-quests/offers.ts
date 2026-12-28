// Which sponsored quests a player may get as a drop, and the place each one
// takes. A place is an active copy of the quest; there are never more copies
// and paid players together than places, so every copy that is finished can be
// paid. Called by game/quests-law/quest-pick.ts.
import { SPONSORED_QUEST_LIMITS as L } from "@hype/contracts/sponsored-quests";
import {
	type mongoose,
	PlayerQuestModel,
	SponsoredQuestModel,
	SponsoredQuestPayoutModel,
} from "@hype/db";

import type { EventCtx } from "../game/core/registry";
import { QUEST_STATUS } from "../game/quests-law/quest-rows";
import { completerReasons, standingOf } from "../player-contracts/gates";
import { heldPlaces, type SponsoredQuestDoc } from "./money";
import { runBy } from "./sponsors";

type Id = mongoose.Types.ObjectId;

const DAY_MS = 86_400_000;

/** What `Quest.sponsor` holds. */
export interface QuestSponsorRow {
	cents: number;
	href: string;
	name: string;
	sponsoredId: Id;
}

interface Candidate {
	_id: Id;
	sponsor?: QuestSponsorRow | null;
}

type Player = Pick<EventCtx, "receivedAt" | "session" | "steamId"> & {
	userId: Id;
};

/** Paid quests of each sponsor for this player in the last days. */
async function paidBySponsor(player: Player): Promise<Map<string, number>> {
	const rows = await SponsoredQuestPayoutModel.aggregate<{
		_id: Id;
		n: number;
	}>([
		{
			$match: {
				paidAt: {
					$gte: new Date(
						player.receivedAt.getTime() - L.payoutWindowDays * DAY_MS
					),
				},
				userId: player.userId,
			},
		},
		{ $group: { _id: "$sponsorId", n: { $sum: 1 } } },
	]).session(player.session);
	return new Map(rows.map((row) => [String(row._id), row.n]));
}

/**
 * The quests of each of these sponsors the player still has to finish, also
 * of one that is closed by now: they are paid too, so they count (#4109).
 */
async function activeBySponsor(
	player: Player,
	steamId: string,
	sponsorIds: readonly Id[]
): Promise<Map<string, number>> {
	const { session, userId } = player;
	const copies = await PlayerQuestModel.find(
		{ $or: [{ userId }, { steamId }], status: QUEST_STATUS.active },
		{ questId: 1 },
		{ session }
	).lean();
	const quests = await SponsoredQuestModel.find(
		{
			questId: { $in: copies.map((copy) => copy.questId) },
			userId: { $in: sponsorIds },
		},
		{ userId: 1 },
		{ session }
	).lean();
	const active = new Map<string, number>();
	for (const quest of quests) {
		const id = String(quest.userId);
		active.set(id, (active.get(id) ?? 0) + 1);
	}
	return active;
}

/** The ids of the sponsored quests in `rows` this player may get now. */
async function openTo(
	player: Player,
	rows: readonly Candidate[]
): Promise<Set<string>> {
	const { receivedAt: now, session } = player;
	const questIds = rows.map((row) => row._id);
	const live = await SponsoredQuestModel.find(
		{ endsAt: { $gt: now }, questId: { $in: questIds }, status: "live" },
		null,
		{ session }
	).lean<SponsoredQuestDoc[]>();
	const standing =
		live.length > 0 ? await standingOf(player.userId, now, session) : null;
	if (!standing || completerReasons(standing).length > 0) {
		return new Set();
	}
	// One read at a time: they share the event's transaction.
	const own = await runBy(live, player, session);
	const had = await PlayerQuestModel.find(
		{
			questId: { $in: questIds },
			$or: [{ userId: player.userId }, { steamId: standing.steamId }],
		},
		{ questId: 1 },
		{ session }
	).lean();
	const hadIds = new Set(had.map((row) => String(row.questId)));
	const paid = await paidBySponsor(player);
	const active = await activeBySponsor(
		player,
		standing.steamId,
		live.map((quest) => quest.userId)
	);
	const held = await heldPlaces(questIds, session);
	return new Set(
		live
			.filter((quest) => {
				const id = String(quest.questId);
				const sponsor = String(quest.userId);
				const fromSponsor =
					(paid.get(sponsor) ?? 0) + (active.get(sponsor) ?? 0);
				return !(
					own.has(String(quest._id)) ||
					hadIds.has(id) ||
					fromSponsor >= L.payoutsPerPlayer ||
					quest.completions + (held.get(id) ?? 0) >= quest.slots
				);
			})
			.map((quest) => String(quest.questId))
	);
}

/** `rows` without the sponsored quests this player may not get now. */
export async function withoutClosedSponsored<T extends Candidate>(
	ctx: EventCtx,
	rows: T[]
): Promise<T[]> {
	const sponsored = rows.filter((row) => row.sponsor);
	if (sponsored.length === 0) {
		return rows;
	}
	const { receivedAt, session, steamId, userId } = ctx;
	const open = userId
		? await openTo({ receivedAt, session, steamId, userId }, sponsored)
		: new Set<string>();
	return rows.filter((row) => !row.sponsor || open.has(String(row._id)));
}

/**
 * Take a place in the transaction that gives the copy. The write makes two
 * drops of one quest at the same moment conflict, so the places counted in
 * `openTo` are right. False: it closed meanwhile.
 */
export async function takePlace(
	ctx: EventCtx,
	sponsor: QuestSponsorRow
): Promise<boolean> {
	const taken = await SponsoredQuestModel.updateOne(
		{
			_id: sponsor.sponsoredId,
			endsAt: { $gt: ctx.receivedAt },
			status: "live",
		},
		{ $inc: { rev: 1 } },
		{ session: ctx.session }
	);
	return taken.modifiedCount === 1;
}
