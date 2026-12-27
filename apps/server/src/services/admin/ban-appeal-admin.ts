// Staff writes on ban appeals (/admin/ban-appeals, #1629): add one a player
// sent somewhere else, edit it, reopen it, answer it, note something for
// staff, delete it. Every change is in the staff log. Deciding one is in
// ./ban-appeal-decide.ts.
import type {
	AdminBanAppealDetail,
	BanAppealCreateInput,
	BanAppealUpdateInput,
} from "@hype/contracts/admin-ban-appeals";
import {
	BAN_APPEAL_STATUS_TEXT,
	isOpenBanAppeal,
} from "@hype/contracts/ban-appeal";
import {
	BanAppealMessageModel,
	BanAppealModel,
	BanReviewModel,
	type mongoose,
	UserModel,
} from "@hype/db";
import { tryToSteamId64 } from "@hype/db/lib/steamid";
import { withTransaction } from "@hype/db/lib/tx";

import { emailTicketReply } from "../email/triggers";
import {
	type AppealRow,
	adminAppealHref,
	createAppealRecord,
	notifyAppellant,
	writeAppealMessage,
} from "../support/ban-appeal-store";
import { APPEAL_TX, lockAppellant, openAppealOf } from "../support/ban-appeals";
import { alertStaff, DISCORD_COLORS } from "../support/discord";
import { type AppealStaff, appealTarget, viewerOf } from "./ban-appeal-powers";
import { getBanAppeal, loadAppeal } from "./ban-appeals";
import {
	activeBanRows,
	appealUnderReview,
	reviewAppeal,
} from "./ban-review-cases";
import { AdminError } from "./errors";
import { logStaffAction } from "./logs";

type Session = mongoose.ClientSession;

/** POST /api/admin/ban-appeals: an appeal on the player's behalf. */
export async function addBanAppeal(
	actor: AppealStaff,
	input: BanAppealCreateInput,
	now = new Date()
): Promise<AdminBanAppealDetail> {
	const steamId = tryToSteamId64(input.steamId);
	const player = steamId
		? await UserModel.findOne({ steamId }, { name: 1 }).lean<{
				_id: mongoose.Types.ObjectId;
				name?: string;
			}>()
		: null;
	if (!(player && steamId)) {
		throw new AdminError(
			404,
			"PLAYER_NOT_FOUND",
			"No player with this SteamID."
		);
	}
	if (String(player._id) === String(actor.id)) {
		throw new AdminError(
			403,
			"OWN_APPEAL",
			"Someone else has to add your own appeal."
		);
	}
	const target = { id: player._id, label: player.name || steamId, steamId };
	const number = await withTransaction(async (session) => {
		await lockAppellant(player._id, session);
		const open = await openAppealOf(player._id, session);
		if (open) {
			throw new AdminError(
				409,
				"APPEAL_OPEN",
				`This player already has an open appeal, #${open.number}.`
			);
		}
		const bans = await activeBanRows(steamId, now, session);
		if (bans.length === 0) {
			throw new AdminError(409, "NOT_BANNED", "This player is not banned.");
		}
		const created = await createAppealRecord(
			{ addedById: actor.id, message: input.message, target },
			now,
			session
		);
		await logStaffAction(
			actor,
			`added ban appeal #${created.number} for ${target.label} <${steamId}>`,
			{ session }
		);
		return created.number;
	}, APPEAL_TX);
	alertStaff({
		color: DISCORD_COLORS.created,
		path: adminAppealHref(number),
		title: `New ban appeal #${number} from ${target.label}`,
	});
	return await getBanAppeal(number, viewerOf(actor), now);
}

/** Open a decided appeal again: the decision goes, the vote starts over. */
async function reopen(
	appeal: AppealRow,
	now: Date,
	session: Session
): Promise<Record<string, unknown>> {
	await lockAppellant(appeal.userId, session);
	const other = await openAppealOf(appeal.userId, session);
	if (other) {
		throw new AdminError(
			409,
			"APPEAL_OPEN",
			`This player already has an open appeal, #${other.number}.`
		);
	}
	await reviewAppeal(
		{
			message: appeal.message,
			target: appealTarget(appeal),
			ticketNumber: appeal.number,
		},
		now,
		session
	);
	return { decidedAt: null, decidedById: null, decisionNote: null };
}

/** PATCH /api/admin/ban-appeals/:number: status and, when staff added it, text. */
export async function updateBanAppeal(
	actor: AppealStaff,
	number: number,
	input: BanAppealUpdateInput,
	now = new Date()
): Promise<AdminBanAppealDetail> {
	await withTransaction(async (session) => {
		const appeal = await loadAppeal(number, session);
		if (String(appeal.userId) === String(actor.id)) {
			throw new AdminError(403, "OWN_APPEAL", "This is your own appeal.");
		}
		const set: Record<string, unknown> = {};
		const did: string[] = [];
		if (input.message !== undefined && input.message !== appeal.message) {
			if (!appeal.addedById) {
				throw new AdminError(
					409,
					"NOT_EDITABLE",
					"Only an appeal staff added can be rewritten."
				);
			}
			set.message = input.message;
			did.push("changed its text");
		}
		if (input.status !== undefined && input.status !== appeal.status) {
			const text = BAN_APPEAL_STATUS_TEXT[input.status].toLowerCase();
			if (isOpenBanAppeal(appeal.status)) {
				did.push(`set it to ${text}`);
			} else {
				Object.assign(set, await reopen(appeal, now, session));
				did.push(
					`reopened it as ${text} (was ${BAN_APPEAL_STATUS_TEXT[appeal.status].toLowerCase()})`
				);
			}
			set.status = input.status;
		}
		if (did.length === 0) {
			return;
		}
		await BanAppealModel.updateOne(
			{ _id: appeal._id },
			{ $set: set },
			{ session }
		);
		await logStaffAction(
			actor,
			`edited ban appeal #${number} of ${appealTarget(appeal).label}: ${did.join(", ")}`,
			{ session }
		);
	}, APPEAL_TX);
	return await getBanAppeal(number, viewerOf(actor), now);
}

/** POST /api/admin/ban-appeals/:number/replies: an answer the player reads. */
export async function replyAsStaff(
	actor: AppealStaff,
	number: number,
	message: string,
	now = new Date()
): Promise<AdminBanAppealDetail> {
	const sent = await withTransaction(async (session) => {
		const appeal = await loadAppeal(number, session);
		if (String(appeal.userId) === String(actor.id)) {
			throw new AdminError(403, "OWN_APPEAL", "This is your own appeal.");
		}
		if (!isOpenBanAppeal(appeal.status)) {
			throw new AdminError(
				409,
				"APPEAL_CLOSED",
				"This appeal is decided. Reopen it to answer."
			);
		}
		const { id } = await writeAppealMessage(
			{
				appealId: appeal._id,
				author: { steamId: actor.steamId ?? null, userId: String(actor.id) },
				message,
				set: { status: "reviewing" },
				staff: true,
			},
			now,
			session
		);
		await notifyAppellant(appeal, "reply", session);
		return { appeal, replyId: id };
	});
	alertStaff({
		color: DISCORD_COLORS.reply,
		path: adminAppealHref(number),
		title: `${actor.name} answered ban appeal #${number}`,
	});
	emailTicketReply({
		appeal: true,
		closed: false,
		message,
		ownerId: sent.appeal.userId,
		replyId: sent.replyId,
		staffName: actor.name,
		subject: "Ban appeal",
		ticketNumber: number,
	});
	return await getBanAppeal(number, viewerOf(actor), now);
}

/** POST /api/admin/ban-appeals/:number/notes: only staff read it. */
export async function addAppealNote(
	actor: AppealStaff,
	number: number,
	text: string,
	now = new Date()
): Promise<AdminBanAppealDetail> {
	const res = await BanAppealModel.updateOne(
		{ number, userId: { $ne: actor.id } },
		{ $push: { notes: { authorId: actor.id, createdAt: now, text } } }
	);
	if (res.matchedCount === 0) {
		await loadAppeal(number);
		throw new AdminError(403, "OWN_APPEAL", "This is your own appeal.");
	}
	return await getBanAppeal(number, viewerOf(actor), now);
}

/** DELETE /api/admin/ban-appeals/:number: the appeal and its messages. */
export async function deleteBanAppeal(
	actor: AppealStaff,
	number: number,
	reason: string
): Promise<{ ok: true }> {
	await withTransaction(async (session) => {
		const appeal = await loadAppeal(number, session);
		if (await appealUnderReview(number, session)) {
			throw new AdminError(
				409,
				"BAN_REVIEW_OPEN",
				"A staff vote on this appeal is running. Decide it first."
			);
		}
		await BanReviewModel.updateMany(
			{ ticketNumber: number },
			{ $set: { ticketNumber: null } },
			{ session }
		);
		await BanAppealMessageModel.deleteMany(
			{ appealId: appeal._id },
			{ session }
		);
		await BanAppealModel.deleteOne({ _id: appeal._id }, { session });
		await logStaffAction(
			actor,
			`deleted ban appeal #${number} of ${appealTarget(appeal).label} (${reason})`,
			{ session }
		);
	});
	return { ok: true };
}
