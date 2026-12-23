// A ban review that lifts a ban as a FALSE ban (#221): the staff member who
// gave the ban gets a strike by itself, in the transaction that closes the
// case (./ban-reviews.ts). "Lifted for another reason" gives none.
//
// The one who gave the ban never votes on it (./ban-review-cases.ts), so they
// have no say in their own strike. No strike for the owner, for an automatic
// ban without an issuer, or for an account that is gone. A false automatic
// ban also takes back the strike that caused it.
import { hasRole, highestRole } from "@hype/auth/lib/roles";
import { type mongoose, StrikeModel, UserModel } from "@hype/db";
import { ALL_SERVERS } from "@hype/db/lib/server-scope";

import type { ReviewCase } from "./ban-review-cases";
import {
	afterTakenBack,
	type TakenBack,
	takeBackStrike,
} from "./strike-remove";
import { afterStrike, recordStrike, STRIKE_SYSTEM } from "./strikes";

export interface FalseBanStrikes {
	/** The issuer's strike, for `afterStrike`. */
	given: { id: string; pending: boolean; steamId: string } | null;
	takenBack: TakenBack[];
}

/** One strike per case, however often the decision is retried. */
const incidentOf = (doc: ReviewCase) =>
	`ban-review:${String(doc._id)}:${String(doc.bannedById)}`;

async function takeBackCause(
	doc: ReviewCase,
	now: Date,
	session: mongoose.ClientSession
): Promise<TakenBack[]> {
	if (!doc.banId) {
		return [];
	}
	const strikes = await StrikeModel.find({
		autoBanIds: doc.banId,
		removedAt: null,
	})
		.session(session)
		.lean();
	const out: TakenBack[] = [];
	for (const strike of strikes) {
		// biome-ignore lint/performance/noAwaitInLoops: writes of one transaction run one at a time
		const taken = await takeBackStrike(
			strike,
			{
				by: STRIKE_SYSTEM,
				reason: "A staff review called its automatic ban false.",
			},
			now,
			session
		);
		if (taken) {
			out.push(taken);
		}
	}
	return out;
}

/** Inside the transaction that lifts a ban as false. */
export async function strikeForFalseBan(
	doc: ReviewCase,
	now: Date,
	session: mongoose.ClientSession
): Promise<FalseBanStrikes> {
	const takenBack = await takeBackCause(doc, now, session);
	const issuer = doc.bannedById
		? await UserModel.findById(doc.bannedById, {
				name: 1,
				role: 1,
				steamId: 1,
			})
				.session(session)
				.lean<{ name?: string; role?: string; steamId?: string }>()
		: null;
	if (!issuer?.steamId || hasRole(issuer.role, "root")) {
		return { given: null, takenBack };
	}
	const strike = await recordStrike(
		{
			giver: null,
			incidentKey: incidentOf(doc),
			reason: `False ban of ${doc.playerName}`.slice(0, 300),
			reviewId: doc._id,
			scope: [ALL_SERVERS],
			source: "false-ban",
			target: {
				id: String(doc.bannedById),
				name: issuer.name ?? "Unknown",
				role: highestRole(issuer.role),
				steamId: issuer.steamId,
			},
		},
		now,
		session
	);
	return {
		given: strike
			? { id: strike.id, pending: strike.pending, steamId: issuer.steamId }
			: null,
		takenBack,
	};
}

/** After the commit of that decision. */
export async function afterFalseBan(
	strikes: FalseBanStrikes,
	now: Date
): Promise<void> {
	for (const taken of strikes.takenBack) {
		// biome-ignore lint/performance/noAwaitInLoops: at most one or two
		await afterTakenBack(taken, { byId: null, review: true }, now);
	}
	if (strikes.given) {
		await afterStrike(strikes.given, now);
	}
}
