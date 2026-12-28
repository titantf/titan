// Members who leave between the end of a guild week and its close. The points of
// a week are counted when it closes, from the members at that moment
// (contract-bars.ts), so without this a player who left on Monday at 00:01 UTC
// took their points out of the week that was over. They are kept on the week
// instead. A deleted account is not: its runs go with it.
import { WEEK_MS, weekStart } from "@hype/contracts/guilds-week";
import { GuildContractWeekModel } from "@hype/db";

import type { MemberLean } from "./dto";
import { type ObjectId, opts, type Session } from "./guards";

interface Leaver {
	joinedAt: Date;
	userId: ObjectId;
}

/** Keep a member who leaves now on the ended weeks that are still open. */
export async function keepInEndedWeeks(
	guildId: ObjectId,
	member: Pick<MemberLean, "joinedAt" | "userId">,
	session: Session,
	nowMs = Date.now()
): Promise<void> {
	await GuildContractWeekModel.updateMany(
		{
			closedAt: null,
			guildId,
			weekStart: { $lte: new Date(weekStart(nowMs) - WEEK_MS) },
		},
		{
			$push: {
				left: {
					joinedAt: member.joinedAt ?? new Date(0),
					userId: member.userId,
				},
			},
		},
		opts(session)
	);
}

/** Who left after the week ended: user id to when they had joined (ms). */
export async function leaversOf(
	weekId: ObjectId,
	session?: Session
): Promise<Map<string, number>> {
	const week = await GuildContractWeekModel.findById(
		weekId,
		{ left: 1 },
		session ? opts(session) : {}
	).lean<{ left?: Leaver[] }>();
	const out = new Map<string, number>();
	for (const { joinedAt, userId } of week?.left ?? []) {
		const id = String(userId);
		// Out, back in and out again: the first time is the one of that week.
		const at = joinedAt.getTime();
		out.set(id, Math.min(out.get(id) ?? at, at));
	}
	return out;
}
