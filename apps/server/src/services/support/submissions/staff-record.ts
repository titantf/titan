// A staff member's own record for the admin application (#1509): how long they
// have been on the team and the reports, tickets and appeals they handled
// lately. Read with the other eligibility signals (./eligibility.ts).
import { ELIGIBILITY_RULES } from "@hype/contracts/staff-eligibility";
import { AdminXpEventModel, RoleGrantModel, ServerLogModel } from "@hype/db";

import { type Actor, isStaffRole } from "../tickets";

const DAY = 86_400_000;

/** Widest "handled" window any position asks about. */
const CASES_WINDOW = Math.max(
	1,
	...Object.values(ELIGIBILITY_RULES).map((r) => r.staffCases?.window ?? 0)
);

export interface StaffRecord {
	/** Reports, tickets and appeals handled in the last CASES_WINDOW days. */
	staffCases: number;
	/** Full days on the team without a break; null: not on the team now. */
	staffDays: number | null;
}

/**
 * When they joined the team: the start saved with the role. A role older than
 * that field counts from its first staff log. Never the grant's own date: a
 * Titan+ grant is the same row and can be much older.
 */
async function startOf(actor: Actor): Promise<Date | null> {
	const [grant, firstLog] = await Promise.all([
		actor.steamId
			? RoleGrantModel.findOne(
					{ steamId: actor.steamId },
					{ staffSince: 1 }
				).lean<{ staffSince?: Date | null }>()
			: null,
		ServerLogModel.findOne({ actorId: actor.userId }, { createdAt: 1 })
			.sort({ createdAt: 1 })
			.lean<{ createdAt?: Date | null }>(),
	]);
	return grant?.staffSince ?? firstLog?.createdAt ?? null;
}

/** One case per report, ticket or appeal; one taken back does not count. */
const casesOf = (actor: Actor, now: number) =>
	AdminXpEventModel.countDocuments({
		createdAt: { $gte: new Date(now - CASES_WINDOW * DAY) },
		kind: "grant",
		revokedAt: null,
		source: { $in: ["report", "appeal"] },
		userId: actor.userId,
	});

/** The staff record of `actor`; a player who is not staff has none. */
export async function staffRecord(
	actor: Actor,
	now: number
): Promise<StaffRecord> {
	if (!isStaffRole(actor.role)) {
		return { staffCases: 0, staffDays: null };
	}
	const [start, staffCases] = await Promise.all([
		startOf(actor),
		casesOf(actor, now),
	]);
	const staffDays = start
		? Math.max(0, Math.floor((now - start.getTime()) / DAY))
		: 0;
	return { staffCases, staffDays };
}
