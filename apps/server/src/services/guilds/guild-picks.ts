// The running week's picked guild contracts of one player (#797). Members
// take a contract their guild picked without a board offer: the board is a
// small first-come stock shared by everyone, and most picks were never on it,
// so members could not take them and their guild's bar never moved. A pick
// taken this way leaves the board's stock alone for other players.
import { WEEK_MS, weekStart } from "@hype/contracts/guilds-week";
import {
	ContractRunModel,
	GuildContractWeekModel,
	GuildMemberModel,
	type mongoose,
} from "@hype/db";

import { COUNTED_STATUSES } from "./contract-bars";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

export interface GuildPick {
	contractId: Id;
	/** When the week (and with it the pick) ends. */
	endsAt: Date;
}

/** The contracts the player's guild picked for the week of `at` (none outside a guild). */
export async function guildPicksOf(
	userId: Id,
	at: Date,
	session?: Session
): Promise<GuildPick[]> {
	const member = await GuildMemberModel.findOne(
		{ userId },
		{ guildId: 1 },
		{ session }
	).lean<{ guildId: Id }>();
	if (!member) {
		return [];
	}
	const start = weekStart(at.getTime());
	const week = await GuildContractWeekModel.findOne(
		{ guildId: member.guildId, weekStart: new Date(start) },
		{ picks: 1 },
		{ session }
	).lean<{ picks?: { contractId: Id }[] }>();
	const endsAt = new Date(start + WEEK_MS);
	return (week?.picks ?? []).map((p) => ({ contractId: p.contractId, endsAt }));
}

/**
 * How often the player took each of these contracts in the guild week of `at`
 * (#4303), whichever guild they were in. A run given up or out of time paid
 * nothing and is not counted. "all": every contract they took that week.
 */
export async function guildTakes(
	userId: Id,
	contractIds: readonly Id[] | "all",
	at: Date,
	session?: Session
): Promise<Map<string, number>> {
	const taken = new Map<string, number>();
	if (contractIds.length === 0) {
		return taken;
	}
	const start = weekStart(at.getTime());
	const runs = await ContractRunModel.find(
		{
			acceptedAt: { $gte: new Date(start), $lt: new Date(start + WEEK_MS) },
			...(contractIds === "all"
				? {}
				: { contractId: { $in: [...contractIds] } }),
			status: { $in: [...COUNTED_STATUSES] },
			userId,
		},
		{ contractId: 1 },
		{ session }
	).lean<{ contractId: Id }[]>();
	for (const run of runs) {
		const id = String(run.contractId);
		taken.set(id, (taken.get(id) ?? 0) + 1);
	}
	return taken;
}

/**
 * The player's guild picks with how often they took each this week. `picking`:
 * the picks, when another part of the request reads them.
 */
export async function guildPicksTaken(
	userId: Id,
	at: Date,
	picking = guildPicksOf(userId, at)
): Promise<(GuildPick & { taken: number })[]> {
	// All takes of the week: they need not wait for the picks (#3182).
	const [picks, taken] = await Promise.all([
		picking,
		guildTakes(userId, "all", at),
	]);
	return picks.map((pick) => ({
		...pick,
		taken: taken.get(String(pick.contractId)) ?? 0,
	}));
}

/** Whether the player's guild picked `contractId` for the week of `at`. */
export async function isGuildPick(
	userId: Id,
	contractId: string,
	at: Date,
	session?: Session
): Promise<boolean> {
	const picks = await guildPicksOf(userId, at, session);
	return picks.some((p) => String(p.contractId) === contractId);
}
