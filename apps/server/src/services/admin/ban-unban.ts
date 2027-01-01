// POST /api/admin/users/:id/unban: who may lift a ban alone.
//
// - The staff member who issued every active ban of the player lifts it now
//   (fixing your own mistake needs no vote). Only the bans looked at are
//   lifted: one that other staff give at that moment stays.
// - Root lifts any ban now. When a vote was open on the player it ends as a
//   root decision; lifting someone else's ban tells all staff.
// - Anyone else opens a staff vote (./ban-reviews.ts, ./ban-review-cases.ts) instead, or is pointed
//   at the vote already open on the player.
import { hasRole } from "@hype/auth/lib/roles";
import { UserModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import {
	type ActiveBanRow,
	activeBanRows,
	findOpenReview,
	type ReviewTarget,
	reviewUnban,
} from "./ban-review-cases";
import { activeStaff, notifyEach } from "./ban-review-notify";
import { runAfterDecision, settleByRootUnban } from "./ban-reviews";
import { unbanFromWebsite } from "./bans";
import { AdminError } from "./errors";
import { logStaffAction, type StaffActor } from "./logs";

export type UnbanResult =
	{ pending: false; revoked: number } | { pending: true; reviewId: string };

type Plan =
	| {
			/** The bans the decision was made on; unset (root): every active one. */
			banIds?: ActiveBanRow["_id"][];
			kind: "direct";
			othersBans: boolean;
	  }
	| { kind: "pending"; reviewId: string }
	| { kind: "settled"; result: Awaited<ReturnType<typeof settleByRootUnban>> };

export async function requestUnban(
	actor: StaffActor & { role: string },
	input: { reason: string; target: ReviewTarget },
	now = new Date()
): Promise<UnbanResult> {
	const { reason, target } = input;
	const root = hasRole(actor.role, "root");
	if (await UserModel.exists({ _id: target.id, movedAt: { $type: "date" } })) {
		throw new AdminError(
			409,
			"ACCOUNT_MOVED",
			"This account was moved to another Steam account and stays locked"
		);
	}
	const plan = await withTransaction<Plan>(async (session) => {
		const rows = target.steamId
			? await activeBanRows(target.steamId, now, session)
			: [];
		const othersBans = rows.some(
			(r) => !r.bannedById || String(r.bannedById) !== String(actor.id)
		);
		const open = await findOpenReview(target.id, session);
		if (root && open) {
			return {
				kind: "settled",
				result: await settleByRootUnban(actor, open, reason, now, session),
			};
		}
		if (root) {
			return { kind: "direct", othersBans };
		}
		const banIds = rows.map((r) => r._id);
		if (!othersBans) {
			return { banIds, kind: "direct", othersBans };
		}
		if (open) {
			return { kind: "pending", reviewId: String(open._id) };
		}
		const reviewId = await reviewUnban(
			{ reason, requestedById: actor.id, target },
			now,
			session
		);
		if (!reviewId) {
			return { banIds, kind: "direct", othersBans: false };
		}
		await logStaffAction(
			actor,
			`asked staff to vote on lifting the ban of ${target.label} (${reason})`,
			{ session }
		);
		return { kind: "pending", reviewId };
	});
	if (plan.kind === "pending") {
		return { pending: true, reviewId: plan.reviewId };
	}
	if (plan.kind === "settled") {
		await runAfterDecision(plan.result, now);
		return { pending: false, revoked: plan.result.revoked };
	}
	const { revoked } = await unbanFromWebsite(
		actor,
		{ ...(plan.banIds ? { banIds: plan.banIds } : {}), reason, target },
		now
	);
	if (root && plan.othersBans && revoked > 0) {
		await withTransaction(async (session) => {
			await notifyEach(
				(await activeStaff(session)).map((s) => s.id),
				{
					href: `/admin/users/${String(target.id)}`,
					message: `${actor.name} (root) lifted ${target.label}'s ban without a staff vote: ${reason}`,
					title: "Ban lifted by root",
					type: "ban-review.root-unban",
				},
				session,
				actor.id
			);
		});
	}
	return { pending: false, revoked };
}
