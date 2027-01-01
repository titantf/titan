// Staff decide on a sponsored quest, and the sponsor can cancel it. Each is
// one transaction: the guarded change of state, the credits that go back, the
// staff log and the notification.
//   approve   pending -> live, players can get it
//   reject    pending -> rejected, everything goes back
//   takedown  live, or closed and still held by players -> taken_down: their
//             copies are closed and everything not paid goes back
//   cancel    sponsor, pending or live -> cancelled: free places go back now,
//             a place a player has goes back if they do not finish it
import type { DailyTask } from "@hype/contracts/daily-contracts";
import type { SponsoredQuestActionResult } from "@hype/contracts/sponsored-quests";
import { SponsoredQuestModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { standingOf } from "../player-contracts/gates";
import { usd } from "../player-contracts/money";
import { retireCopies } from "./daily-row";
import { summaryOf } from "./dto";
import {
	SPONSORED_QUEST_ERRORS as E,
	questNotEligible,
	questNotFound,
	questWrongState,
	SponsoredQuestError,
} from "./errors";
import { refundFree, type SponsoredQuestDoc } from "./money";
import { notifySponsoredQuest } from "./notify";
import { runBy, sponsorOf } from "./sponsors";
import { buildSponsored, closeQuest, goLive } from "./state";

async function requireQuest(id: string): Promise<SponsoredQuestDoc> {
	const quest =
		await SponsoredQuestModel.findById(id).lean<SponsoredQuestDoc>();
	if (!quest) {
		throw questNotFound();
	}
	return quest;
}

const label = (quest: SponsoredQuestDoc) =>
	`sponsored quest "${quest.description}" of ${sponsorOf(quest).name} (${String(quest._id)})`;

const answer = async (
	quest: SponsoredQuestDoc,
	refundedCents: number
): Promise<SponsoredQuestActionResult> => ({
	quest: await summaryOf(quest._id),
	refundedCents,
});

/** Staff leave the decisions that touch other players' money to others. */
async function refuseOwnQuest(
	quest: Parameters<typeof runBy>[0][number],
	actor: StaffActor,
	what: string
): Promise<void> {
	const own = await runBy([quest], {
		steamId: actor.steamId,
		userId: actor.id,
	});
	if (own.size > 0) {
		throw new SponsoredQuestError(
			E.ownQuest.status,
			E.ownQuest.code,
			`This is your own sponsored quest, or one of a server you run. Another staff member has to ${what}.`
		);
	}
}

export async function approveSponsoredQuest(
	id: string,
	actor: StaffActor,
	reason: string,
	now = new Date()
): Promise<SponsoredQuestActionResult> {
	const quest = await requireQuest(id);
	await refuseOwnQuest(quest, actor, "approve it");
	const sponsor = await standingOf(quest.userId, now);
	if (!sponsor || sponsor.banned || sponsor.tradeBanned) {
		throw questNotEligible([
			"The sponsor is banned now. Reject this quest, so their credits go back.",
		]);
	}
	const built = await buildSponsored(
		{
			description: quest.description,
			goal: quest.goal,
			task: quest.task as DailyTask,
		},
		null
	);
	await withTransaction(async (session) => {
		if (!(await goLive(quest, built, { actor, reason }, now, session))) {
			throw questWrongState("Only a quest waiting for review can be approved.");
		}
		await logStaffAction(actor, `approved ${label(quest)} (${reason})`, {
			session,
		});
		await notifySponsoredQuest(
			quest.userId,
			quest,
			{ kind: "approved" },
			session
		);
	});
	return await answer(quest, 0);
}

export async function rejectSponsoredQuest(
	id: string,
	actor: StaffActor,
	reason: string,
	now = new Date()
): Promise<SponsoredQuestActionResult> {
	const quest = await requireQuest(id);
	const cents = await withTransaction(async (session) => {
		const review = { actor, reason };
		if (
			!(await closeQuest(
				quest._id,
				["pending"],
				"rejected",
				now,
				session,
				review
			))
		) {
			throw questWrongState("Only a quest waiting for review can be rejected.");
		}
		const refund = await refundFree(quest._id, now, session);
		await logStaffAction(
			actor,
			`rejected ${label(quest)}, gave ${usd(refund.cents)} back (${reason})`,
			{ session }
		);
		await notifySponsoredQuest(
			quest.userId,
			quest,
			{ kind: "rejected", reason, refundCents: refund.cents },
			session
		);
		return refund.cents;
	});
	return await answer(quest, cents);
}

export async function takeDownSponsoredQuest(
	id: string,
	actor: StaffActor,
	reason: string,
	now = new Date()
): Promise<SponsoredQuestActionResult> {
	const quest = await requireQuest(id);
	await refuseOwnQuest(quest, actor, "take it down");
	const cents = await withTransaction(async (session) => {
		const closed = await closeQuest(
			quest._id,
			["live", "ended", "cancelled"],
			"taken_down",
			now,
			session,
			{ actor, reason }
		);
		if (!closed) {
			throw questWrongState(
				"Only a live quest, or one players still have, can be taken down."
			);
		}
		if (closed.questId) {
			await retireCopies(closed.questId, session);
		}
		const refund = await refundFree(quest._id, now, session);
		await logStaffAction(
			actor,
			`took down ${label(quest)}, gave ${usd(refund.cents)} back (${reason})`,
			{ session }
		);
		await notifySponsoredQuest(
			quest.userId,
			quest,
			{ kind: "takenDown", reason, refundCents: refund.cents },
			session
		);
		return refund.cents;
	});
	return await answer(quest, cents);
}

export async function cancelSponsoredQuest(
	id: string,
	userId: string,
	now = new Date()
): Promise<SponsoredQuestActionResult> {
	const quest = await requireQuest(id);
	if (String(quest.userId) !== userId) {
		// The same answer as for one that is not there: it is not theirs to see.
		throw questNotFound();
	}
	const cents = await withTransaction(async (session) => {
		if (
			!(await closeQuest(
				quest._id,
				["pending", "live"],
				"cancelled",
				now,
				session
			))
		) {
			throw questWrongState("This quest is already closed.");
		}
		return (await refundFree(quest._id, now, session)).cents;
	});
	return await answer(quest, cents);
}
