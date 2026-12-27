// A player's own ban appeals on the ban page (#1474, #1629): what a banned
// account may read, answer and send. Every read and write is bound to the
// caller's account, so a number that is not theirs finds nothing, and nothing
// else on the site opens here. The routes are in routes/core/ban-appeal.ts,
// the records in ./ban-appeal-store.ts.
import {
	type AppealedBan,
	type BanAppealResponse,
	type BanAppealStatus,
	type BanAppealThread,
	isOpenBanAppeal,
	OPEN_BAN_APPEAL_STATUSES,
} from "@hype/contracts/ban-appeal";
import { BanAppealModel, RateLimitModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { BanInfo } from "../core/bans";
import { replyTextForPlayer } from "./ban-appeal-decision";
import {
	type AppealRow,
	adminAppealHref,
	appealConversation,
	appealMessages,
	appealStatusLabel,
	createAppealRecord,
	writeAppealMessage,
} from "./ban-appeal-store";
import { alertStaff, DISCORD_COLORS } from "./discord";
import { supportConflict, supportNotFound } from "./errors";
import type { ClientSession, ObjectIdType } from "./mongo";
import { loadPeople } from "./people";
import type { Actor } from "./tickets";

/** Other appeals listed under the one shown. */
const OTHERS_MAX = 50;
/** Lock rows expire on their own (TTL index on `rate_limits.resetAt`). */
const LOCK_TTL_MS = 60_000;
/**
 * Every send of one player waits on one lock row, so a few quick sends must
 * not use up the tries and answer 503 while the first one was saved.
 */
export const APPEAL_TX = { maxRetries: 20 };

const statusView = (
	a: Pick<AppealRow, "createdAt" | "number" | "status">
): BanAppealStatus => ({
	createdAt: a.createdAt.toISOString(),
	number: a.number,
	status: a.status,
	statusLabel: appealStatusLabel(a.status),
});

/** The player's latest ban appeal (open or not), for the /banned page. */
export async function latestBanAppeal(
	userId: string | ObjectIdType
): Promise<BanAppealStatus | null> {
	const appeal = await BanAppealModel.findOne({ userId })
		.sort({ createdAt: -1, _id: -1 })
		.select({ createdAt: 1, number: 1, status: 1 })
		.lean<AppealRow>();
	return appeal ? statusView(appeal) : null;
}

const appealedBan = (ban: AppealRow["ban"]): AppealedBan | null =>
	ban
		? {
				expiresAt: ban.permanent
					? null
					: (ban.expiresAt?.toISOString() ?? null),
				issuedAt: ban.issuedAt?.toISOString() ?? null,
				permanent: ban.permanent === true,
				reason: ban.reason ?? "",
			}
		: null;

/** One appeal as a conversation: only the fields its player may see. */
async function playerThread(
	appeal: AppealRow,
	banned: boolean
): Promise<BanAppealThread> {
	const replies = await appealMessages(appeal._id);
	const people = await loadPeople([
		appeal.userId,
		...replies.map((r) => r.userId),
	]);
	return {
		...statusView(appeal),
		ban: appealedBan(appeal.ban),
		canReply: banned && isOpenBanAppeal(appeal.status),
		messages: appealConversation(appeal, replies, people, replyTextForPlayer),
	};
}

/**
 * The player's appeals for the ban page: the one asked for by `number` (else
 * the latest) as a conversation, and the others in a list. `ban` is the ban
 * that holds now, on any server.
 */
export async function ownBanAppeals(
	/** Null: a banned SteamID without an account, which has no appeals. */
	userId: string | null,
	{ ban, number }: { ban: BanInfo | null; number?: number | undefined }
): Promise<BanAppealResponse> {
	const rows = userId
		? await BanAppealModel.find({ userId }, { notes: 0 })
				.sort({ createdAt: -1, _id: -1 })
				.limit(OTHERS_MAX)
				.lean<AppealRow[]>()
		: [];
	const shown =
		number === undefined ? rows[0] : rows.find((r) => r.number === number);
	return {
		appeal: shown ? await playerThread(shown, ban !== null) : null,
		ban: ban
			? appealedBan({
					expiresAt: ban.expiresAt,
					issuedAt: ban.createdAt,
					permanent: ban.permanent,
					reason: ban.reason,
				})
			: null,
		canAppeal:
			userId !== null &&
			ban !== null &&
			!rows.some((r) => isOpenBanAppeal(r.status)),
		others: rows.filter((r) => r !== shown).map(statusView),
	};
}

/** Serialize the appeals of one player: concurrent sends conflict here. */
export async function lockAppellant(
	userId: string | ObjectIdType,
	session: ClientSession
): Promise<void> {
	await RateLimitModel.updateOne(
		{ key: `lock:support.ban-appeal:${String(userId)}` },
		{
			$inc: { count: 1 },
			$set: { resetAt: new Date(Date.now() + LOCK_TTL_MS) },
		},
		{ session, upsert: true }
	);
}

/** The player's open appeal, if any (at most one). */
export async function openAppealOf(
	userId: string | ObjectIdType,
	session: ClientSession
): Promise<{ number: number } | null> {
	return await BanAppealModel.findOne({
		status: { $in: OPEN_BAN_APPEAL_STATUSES },
		userId,
	})
		.select({ number: 1 })
		.session(session)
		.lean<{ number: number }>();
}

/**
 * Send an appeal. The banned player can not hold a session: the caller proved
 * the SteamID with a ban token. One open appeal at a time: a second one while
 * one is open returns that appeal instead.
 *
 * Atomic: the check and the insert run in one transaction that also writes a
 * per-player lock row, so concurrent sends conflict on that row and the
 * retried ones see the appeal the first one committed (one appeal, one staff
 * alert).
 */
export async function createBanAppeal(
	actor: Actor,
	message: string,
	now = new Date()
): Promise<{ created: boolean; number: number }> {
	const result = await withTransaction(async (session) => {
		await lockAppellant(actor.userId, session);
		const open = await openAppealOf(actor.userId, session);
		if (open) {
			return { created: false, number: open.number };
		}
		const { number } = await createAppealRecord(
			{
				message,
				target: {
					id: actor.userId,
					label: actor.name,
					steamId: actor.steamId ?? null,
				},
			},
			now,
			session
		);
		return { created: true, number };
	}, APPEAL_TX);
	if (result.created) {
		alertStaff({
			color: DISCORD_COLORS.created,
			path: adminAppealHref(result.number),
			title: `New ban appeal #${result.number} from ${actor.name}`,
		});
	}
	return result;
}

/**
 * Answer one's own appeal while it is open. Any other number, of someone
 * else's appeal or a ticket, is not found.
 */
export async function replyToBanAppeal(
	actor: Actor,
	number: number,
	message: string,
	now = new Date()
) {
	const result = await withTransaction(async (session) => {
		const appeal = await BanAppealModel.findOne({
			number,
			userId: actor.userId,
		})
			.select({ status: 1 })
			.session(session)
			.lean<Pick<AppealRow, "_id" | "status">>();
		if (!appeal) {
			throw supportNotFound("This appeal does not exist.");
		}
		if (!isOpenBanAppeal(appeal.status)) {
			throw supportConflict(
				"APPEAL_CLOSED",
				"This appeal is decided and takes no more replies."
			);
		}
		const { id } = await writeAppealMessage(
			{ appealId: appeal._id, author: actor, message, staff: false },
			now,
			session
		);
		return { replyId: id, status: appeal.status };
	});
	alertStaff({
		color: DISCORD_COLORS.reply,
		path: adminAppealHref(number),
		title: `${actor.name} answered on ban appeal #${number}`,
	});
	return {
		number,
		replyId: result.replyId,
		status: result.status,
		statusLabel: appealStatusLabel(result.status),
	};
}
