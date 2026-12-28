// Trade bans (#1695): the one place that writes them. Giving one, lifting it
// and answering its appeal run in one transaction with the player's
// notification and the staff log. A new ban also withdraws the player's open
// trade offers, which gives the held items back to both sides
// (../market/ban-cleanup.ts). Listings, buy orders and posts stay as they are:
// nobody can use them while the ban lasts, the player can still take them
// down, and they work again when it ends.
//
// One trade ban at a time: the player's user row is locked first, so two
// staff members at the same moment do not both give one.
import {
	TRADE_BAN_PATH,
	type TradeBanAnswer,
	type TradeBanInput,
} from "@hype/contracts/trade-bans";
import { type mongoose, TradeBanModel, UserModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { notify } from "../core/notifications";
import { activeTradeBanFilter } from "../core/trade-bans";
import {
	afterBanCleanup,
	banCleanupNote,
	closeTradingOnBan,
} from "../market/ban-cleanup";
import { AdminError } from "./errors";
import { logStaffAction } from "./logs";
import {
	mayDecideTradeBan,
	type TradeBanLean,
	type TradeBanStaff,
	tradeBanInForce,
} from "./trade-ban-views";

type Session = mongoose.ClientSession;

export interface TradeBanTarget {
	id: string;
	name: string;
	steamId: string;
}

const DAY_MS = 86_400_000;

const lengthText = (days: number | null): string => {
	if (days === null) {
		return "no end date";
	}
	return days === 1 ? "1 day" : `${days} days`;
};

const label = (target: Pick<TradeBanTarget, "name" | "steamId">) =>
	`"${target.steamId}" (${target.name})`;

/** POST /api/admin/users/:id/trade-bans. The caller checked the roles. */
export async function giveTradeBan(
	actor: TradeBanStaff,
	target: TradeBanTarget,
	input: TradeBanInput,
	now = new Date()
): Promise<{ id: string }> {
	const { closed, id } = await withTransaction(async (session) => {
		await UserModel.updateOne(
			{ _id: target.id },
			{ $set: { updatedAt: new Date() } },
			{ session }
		);
		const standing = await TradeBanModel.exists({
			...activeTradeBanFilter(now),
			userId: target.id,
		}).session(session);
		if (standing) {
			throw new AdminError(
				409,
				"ALREADY_TRADE_BANNED",
				"This player already has a trade ban. Lift it first to give another."
			);
		}
		const [doc] = await TradeBanModel.create(
			[
				{
					createdAt: now,
					expiresAt:
						input.days === null
							? null
							: new Date(now.getTime() + input.days * DAY_MS),
					issuedById: actor.id,
					reason: input.reason,
					steamId: target.steamId,
					userId: target.id,
				},
			],
			{ session }
		);
		if (!doc) {
			throw new Error("trade ban insert failed");
		}
		const cleanup = await closeTradingOnBan({
			now,
			permanent: false,
			session,
			staffId: actor.id,
			target: { steamId: target.steamId, userId: target.id },
		});
		await notify(
			{
				category: "system",
				href: TRADE_BAN_PATH,
				message: `Reason: ${input.reason}. Your items stay yours, and you can still play. You can appeal once.`,
				recipientId: target.id,
				title:
					input.days === null
						? "You have a trade ban"
						: `You have a trade ban for ${lengthText(input.days)}`,
				type: "trade-ban.given",
			},
			session
		);
		await logStaffAction(
			actor,
			`gave ${label(target)} a trade ban, ${lengthText(input.days)} (${input.reason})${banCleanupNote(cleanup)}`,
			{
				on: {
					target: `trade-ban:${String(doc._id)}`,
					undo: { id: String(doc._id), kind: "trade-ban" },
				},
				session,
			}
		);
		return { closed: cleanup, id: String(doc._id) };
	});
	afterBanCleanup(closed);
	return { id };
}

/** The ban and its player, when `actor` may decide about it and it is in force. */
async function loadForDecision(
	actor: TradeBanStaff,
	banId: string,
	now: Date,
	session: Session
): Promise<{ ban: TradeBanLean; target: TradeBanTarget }> {
	const ban = await TradeBanModel.findById(banId)
		.session(session)
		.lean<TradeBanLean>();
	if (!ban) {
		throw new AdminError(404, "TRADE_BAN_NOT_FOUND", "Trade ban not found.");
	}
	const player = await UserModel.findById(ban.userId, { name: 1, role: 1 })
		.session(session)
		.lean<{ name?: string; role?: string | null }>();
	if (!mayDecideTradeBan(actor, ban, player?.role)) {
		throw new AdminError(
			403,
			"FORBIDDEN",
			"Only the staff member who gave this trade ban or an admin can do this."
		);
	}
	if (!tradeBanInForce(ban, now)) {
		throw new AdminError(
			409,
			"TRADE_BAN_ENDED",
			"This trade ban has already ended."
		);
	}
	return {
		ban,
		target: {
			id: String(ban.userId),
			name: player?.name ?? "Unknown",
			steamId: ban.steamId,
		},
	};
}

/**
 * Change the ban `loadForDecision` read. The filter repeats what was read, so
 * of two staff members who decide at the same moment one gets the error.
 */
async function writeDecision(
	ban: TradeBanLean,
	set: Record<string, unknown>,
	session: Session
): Promise<void> {
	const res = await TradeBanModel.updateOne(
		{
			_id: ban._id,
			"appeal.status": ban.appeal?.status ?? null,
			liftedAt: null,
		},
		{ $set: set },
		{ session }
	);
	if (res.matchedCount === 0) {
		throw new AdminError(
			409,
			"TRADE_BAN_CHANGED",
			"This trade ban just changed. Look at it again."
		);
	}
}

/** POST /api/admin/trade-bans/:id/lift. An open appeal counts as accepted. */
export async function liftTradeBan(
	actor: TradeBanStaff,
	banId: string,
	reason: string,
	now = new Date()
): Promise<void> {
	await withTransaction(async (session) => {
		const { ban, target } = await loadForDecision(actor, banId, now, session);
		await writeDecision(
			ban,
			{
				liftedAt: now,
				liftedById: actor.id,
				liftReason: reason,
				...(ban.appeal?.status === "open"
					? {
							"appeal.decidedAt": now,
							"appeal.decidedById": actor.id,
							"appeal.status": "accepted",
						}
					: {}),
			},
			session
		);
		await notify(
			{
				category: "system",
				href: "/trading",
				message: "You can trade again.",
				recipientId: target.id,
				title: "Your trade ban was lifted",
				type: "trade-ban.lifted",
			},
			session
		);
		await logStaffAction(
			actor,
			`lifted the trade ban of ${label(target)} (${reason})`,
			{ on: { target: `trade-ban:${banId}` }, session }
		);
	});
}

/** POST /api/admin/trade-bans/:id/appeal: the answer the player reads. */
export async function answerTradeBanAppeal(
	actor: TradeBanStaff,
	banId: string,
	{ accept, answer }: TradeBanAnswer,
	now = new Date()
): Promise<void> {
	await withTransaction(async (session) => {
		const { ban, target } = await loadForDecision(actor, banId, now, session);
		if (ban.appeal?.status !== "open") {
			throw new AdminError(
				409,
				"NO_OPEN_APPEAL",
				"There is no appeal to answer on this trade ban."
			);
		}
		await writeDecision(
			ban,
			{
				"appeal.answer": answer,
				"appeal.decidedAt": now,
				"appeal.decidedById": actor.id,
				"appeal.status": accept ? "accepted" : "declined",
				...(accept
					? { liftedAt: now, liftedById: actor.id, liftReason: answer }
					: {}),
			},
			session
		);
		await notify(
			{
				category: "system",
				href: accept ? "/trading" : TRADE_BAN_PATH,
				message: accept ? `You can trade again. ${answer}` : answer,
				recipientId: target.id,
				title: accept
					? "Your trade ban appeal was accepted"
					: "Your trade ban appeal was declined",
				type: accept
					? "trade-ban.appeal-accepted"
					: "trade-ban.appeal-declined",
			},
			session
		);
		await logStaffAction(
			actor,
			`${accept ? "accepted" : "declined"} the trade ban appeal of ${label(target)} (${answer})`,
			// Declining keeps the ban, so giving it can still be undone.
			{ on: accept ? { target: `trade-ban:${banId}` } : undefined, session }
		);
	});
}

/** POST /api/me/trade-ban/appeal: once per ban, while it is in force. */
export async function appealTradeBan(
	userId: string,
	message: string,
	now = new Date()
): Promise<void> {
	const sent = await TradeBanModel.updateOne(
		{ ...activeTradeBanFilter(now), appeal: null, userId },
		{ $set: { appeal: { message, sentAt: now, status: "open" } } }
	);
	if (sent.matchedCount > 0) {
		return;
	}
	const standing = await TradeBanModel.exists({
		...activeTradeBanFilter(now),
		userId,
	});
	throw standing
		? new AdminError(409, "APPEAL_SENT", "You already appealed this trade ban.")
		: new AdminError(404, "NO_TRADE_BAN", "You have no trade ban.");
}
