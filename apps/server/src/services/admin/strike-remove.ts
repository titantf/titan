// Taking a strike back (#221): on appeal, after a mistake, or because a ban
// review called its automatic ban false (./strike-false-ban.ts).
//
// The strike stays in the history and stops counting. When the player falls
// below the limit, the automatic bans that hung on their strikes are lifted
// in the same transaction, and the permanent ban that waited for a
// confirmation is dropped. An open appeal is answered when no other ban is
// left. A ban someone gave by hand (a timed ban with a
// warning, a ban for cheating) stays. Staff rights do not come back by
// themselves: root gives them again on the staff page.
import {
	hasRole,
	highestRole,
	outranks,
	type Role,
} from "@hype/auth/lib/roles";
import type {
	StrikeRemovedResponse,
	StrikeRemoveInput,
} from "@hype/contracts/strikes";
import { BanModel, type mongoose, StrikeModel, UserModel } from "@hype/db";
import { activeBanFilter } from "@hype/db/lib/bans";
import { isAllServers } from "@hype/db/lib/server-scope";
import { withTransaction } from "@hype/db/lib/tx";

import { adminXpBansLifted } from "../admin-xp/hooks-bans";
import { notify } from "../core/notifications";
import {
	APPEAL_STRIKE_TEXT,
	type AppealMail,
	mailAppealDecision,
	postAppealDecision,
} from "../support/ban-appeal-decision";
import { type LiftedBan, mirrorActiveBan, resyncBans } from "./ban-lift";
import {
	activeBanRows,
	findOpenReview,
	voidOpenReview,
} from "./ban-review-cases";
import { staffScopeOf } from "./ban-scope";
import { AdminError } from "./errors";
import { type LogActor, logStaffAction, type StaffActor } from "./logs";
import { getStrikeSettings } from "./strike-settings";

type Session = mongoose.ClientSession;
type Id = string | mongoose.Types.ObjectId;

interface StrikeRow {
	_id: mongoose.Types.ObjectId;
	reason: string;
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

export interface TakenBack {
	active: number;
	lifted: LiftedBan[];
	limit: number;
	/** The answer to the appeal this settled, to mail after the commit. */
	mail: AppealMail | null;
	steamId: string;
}

/** The automatic bans of the player that are still in force. */
async function standingAutoBans(
	strike: StrikeRow,
	now: Date,
	session: Session
) {
	const strikes = await StrikeModel.find(
		{ userId: strike.userId },
		{ autoBanIds: 1 }
	)
		.session(session)
		.lean();
	const ids = strikes.flatMap((s) => s.autoBanIds ?? []);
	if (ids.length === 0) {
		return [];
	}
	return await BanModel.find(
		{ ...activeBanFilter(strike.steamId, now, "any"), _id: { $in: ids } },
		{ bannedById: 1, createdAt: 1 }
	)
		.session(session)
		.lean();
}

/**
 * Lift the automatic bans, end a staff vote that was about them, and answer
 * the player's open appeal when no other ban is left.
 */
async function liftAutoBans(
	strike: StrikeRow,
	input: {
		by: LogActor;
		mayLift?: (issuers: (Id | null)[]) => void;
		reason: string;
	},
	now: Date,
	session: Session
): Promise<Pick<TakenBack, "lifted" | "mail">> {
	const { by, mayLift, reason } = input;
	const bans = await standingAutoBans(strike, now, session);
	if (bans.length === 0) {
		return { lifted: [], mail: null };
	}
	mayLift?.(bans.map((b) => b.bannedById ?? null));
	await BanModel.updateMany(
		{ _id: { $in: bans.map((b) => b._id) }, revokedAt: { $exists: false } },
		{ $set: { revokedAt: now, revokedById: by.id } },
		{ session }
	);
	await mirrorActiveBan(strike.userId, strike.steamId, now, session);
	const free = (await activeBanRows(strike.steamId, now, session)).length === 0;
	const review = await findOpenReview(strike.userId, session);
	if (review) {
		const gone = new Set(bans.map((b) => String(b._id)));
		if (gone.has(String(review.banId)) || free) {
			await voidOpenReview(
				strike.userId,
				`${by.name} took back a strike, which lifted the ban.`,
				now,
				session
			);
		}
	}
	const mail = free
		? await postAppealDecision(
				{ userId: strike.userId },
				{
					byId: by.id,
					message: APPEAL_STRIKE_TEXT,
					note: reason,
					outcome: "accepted",
				},
				now,
				session
			)
		: null;
	return {
		lifted: bans.map((b) => ({
			bannedById: b.bannedById ?? null,
			createdAt: b.createdAt,
			id: String(b._id),
		})),
		mail,
	};
}

/**
 * The strike the permanent ban waited on is gone, but the player is still at
 * the limit: the newest one left waits, unless staff decided about it already.
 */
async function waitOnNewest(userId: Id, session: Session): Promise<void> {
	const newest = await StrikeModel.findOne(
		{ removedAt: null, userId },
		{ confirm: 1 }
	)
		.sort({ createdAt: -1, _id: -1 })
		.session(session)
		.lean();
	if (newest && !newest.confirm) {
		await StrikeModel.updateOne(
			{ _id: newest._id },
			{ $set: { confirm: "waiting" } },
			{ session }
		);
	}
}

/**
 * Take one strike back inside the caller's transaction. Null when it was
 * taken back already. `mayLift` throws when the caller may not lift the bans
 * of these issuers.
 */
export async function takeBackStrike(
	strike: StrikeRow,
	input: {
		by: LogActor;
		mayLift?: (issuers: (Id | null)[]) => void;
		reason: string;
	},
	now: Date,
	session: Session
): Promise<TakenBack | null> {
	const { by, reason } = input;
	// The same lock as `recordStrike`: count and ban agree with each other.
	await UserModel.updateOne(
		{ _id: strike.userId },
		{ $set: { updatedAt: new Date() } },
		{ session }
	);
	const res = await StrikeModel.updateOne(
		{ _id: strike._id, removedAt: null },
		{
			$set: {
				pendingBan: null,
				removedAt: now,
				removedById: by.id,
				removeReason: reason,
			},
		},
		{ session }
	);
	if (res.modifiedCount === 0) {
		return null;
	}
	const waited = await StrikeModel.updateOne(
		{ _id: strike._id, confirm: "waiting" },
		{ $set: { confirm: null } },
		{ session }
	);
	const { limit } = await getStrikeSettings(session);
	const active = await StrikeModel.countDocuments({
		removedAt: null,
		userId: strike.userId,
	}).session(session);
	let lifted: LiftedBan[] = [];
	let mail: AppealMail | null = null;
	if (active < limit) {
		await StrikeModel.updateMany(
			{ "pendingBan.auto": true, userId: strike.userId },
			{ $set: { pendingBan: null } },
			{ session }
		);
		await StrikeModel.updateMany(
			{ confirm: "waiting", userId: strike.userId },
			{ $set: { confirm: null } },
			{ session }
		);
		({ lifted, mail } = await liftAutoBans(strike, input, now, session));
	} else if (waited.modifiedCount > 0) {
		await waitOnNewest(strike.userId, session);
	}
	await logStaffAction(
		by,
		`took back a strike of "${strike.steamId}" (${strike.reason}): ${reason} [${active} of ${limit} left]${lifted.length ? ` [${lifted.length} automatic bans lifted]` : ""}`,
		{ session }
	);
	await notify(
		{
			category: "system",
			href: "/bans",
			message: `Staff took back your strike "${strike.reason}". You have ${active} of ${limit} strikes now.${lifted.length ? " Your automatic ban was lifted." : ""}`,
			recipientId: strike.userId,
			title: "Strike taken back",
			type: "strike.removed",
		},
		session
	);
	return { active, lifted, limit, mail, steamId: strike.steamId };
}

/**
 * After the commit: the appeal-result mail, and the game servers and the site
 * lockout see the unban.
 */
export async function afterTakenBack(
	taken: TakenBack,
	how: { byId: Id | null; review: boolean },
	now: Date
): Promise<void> {
	if (taken.lifted.length === 0) {
		return;
	}
	if (taken.mail) {
		mailAppealDecision(taken.mail);
	}
	await adminXpBansLifted(taken.lifted, how, now);
	await resyncBans(taken.steamId, now);
}

/** Who may take this strike back, whatever hangs on it. */
export function mayRemoveStrike(
	viewer: { id: Id; role: Role },
	strike: {
		givenById?: Id | null;
		targetRole?: string | null;
		userId: Id;
	},
	roleNow: Role
): boolean {
	return (
		String(strike.userId) !== String(viewer.id) &&
		outranks(viewer.role, roleNow) &&
		outranks(viewer.role, strike.targetRole) &&
		(hasRole(viewer.role, "admin") ||
			String(strike.givenById ?? "") === String(viewer.id))
	);
}

/**
 * POST /api/admin/strikes/:id/remove. The giver may take their own strike
 * back; anyone else needs the admin role. Never your own strike, and never
 * one of someone at or above your own rank. Lifting an automatic ban that is
 * not in the remover's name also needs admin rights on every server.
 */
export async function removeStrike(
	actor: StaffActor & { role: Role },
	strikeId: string,
	input: StrikeRemoveInput,
	now = new Date()
): Promise<StrikeRemovedResponse> {
	const strike = await StrikeModel.findById(strikeId).lean();
	if (!strike) {
		throw new AdminError(
			404,
			"STRIKE_NOT_FOUND",
			"This strike does not exist."
		);
	}
	const user = await UserModel.findById(strike.userId, { role: 1 }).lean();
	if (!mayRemoveStrike(actor, strike, highestRole(user?.role))) {
		throw new AdminError(
			403,
			"FORBIDDEN",
			"Only the staff member who gave this strike, or an admin above this player's role, can take it back."
		);
	}
	const everywhere = isAllServers(await staffScopeOf(actor));
	const mayLift = (issuers: (Id | null)[]) => {
		if (issuers.every((id) => id && String(id) === String(actor.id))) {
			return;
		}
		if (!hasRole(actor.role, "admin")) {
			throw new AdminError(
				403,
				"STRIKE_BAN_NEEDS_ADMIN",
				"Taking this strike back lifts an automatic ban: ask an admin."
			);
		}
		if (!everywhere) {
			throw new AdminError(
				403,
				"OUTSIDE_STAFF_SCOPE",
				"Taking this strike back lifts a ban on every server, and your staff role is limited to some."
			);
		}
	};
	const taken = await withTransaction(async (session) => {
		const result = await takeBackStrike(
			strike,
			{ by: actor, mayLift, reason: input.reason },
			now,
			session
		);
		if (!result) {
			throw new AdminError(
				409,
				"STRIKE_REMOVED",
				"This strike was already taken back."
			);
		}
		return result;
	});
	await afterTakenBack(taken, { byId: actor.id, review: false }, now);
	return {
		active: taken.active,
		limit: taken.limit,
		ok: true,
		unbanned: taken.lifted.length > 0,
	};
}
