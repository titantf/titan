// Reward ticket reads, the Titan+ redemption and staff adjustments.
//
// Redemption is the only way to spend tickets and it only buys Titan+ time,
// through the same `extendPlus` + `notifyPlusGift` path as advent and
// challenge rewards. It never touches gems, credits or metal.
import { DomainError } from "@hype/contracts/errors";
import {
	REWARD_TICKET_REASON_TEXT,
	type RewardTicketEntry,
	type RewardTicketRedeemInput,
	type RewardTicketRedeemResult,
	type RewardTicketSummary,
} from "@hype/contracts/reward-tickets";
import {
	mongoose,
	ProfileModel,
	RewardTicketEntryModel,
	RewardTicketWalletModel,
} from "@hype/db";
import {
	type CursorQuery,
	cursorFilter,
	cursorPage,
} from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { extendPlus, isLifetime, notifyPlusGift } from "../commerce/plus";
import { clawbackTickets, creditTickets, debitTickets } from "./ledger";
import { getTicketSettings } from "./settings";

const DAY_MS = 86_400_000;

const oid = (id: string | mongoose.Types.ObjectId) =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

interface WalletRow {
	balance?: number;
	earned?: number;
	spent?: number;
}

/** GET /api/commerce/tickets and the staff view of a player. */
export async function ticketSummary(
	userId: string
): Promise<RewardTicketSummary> {
	const [wallet, profile, settings] = await Promise.all([
		RewardTicketWalletModel.findOne({ userId: oid(userId) }).lean<WalletRow>(),
		ProfileModel.findOne({ userId: oid(userId) }, { plusUntil: 1 }).lean<{
			plusUntil?: Date | null;
		}>(),
		getTicketSettings(),
	]);
	return {
		balance: wallet?.balance ?? 0,
		earned: wallet?.earned ?? 0,
		plusLifetime: isLifetime(profile?.plusUntil),
		plusUntil: profile?.plusUntil ? profile.plusUntil.toISOString() : null,
		settings,
		spent: wallet?.spent ?? 0,
	};
}

interface EntryRow {
	_id: mongoose.Types.ObjectId;
	balanceAfter: number;
	createdAt: Date;
	delta: number;
	note?: string;
	reason: RewardTicketEntry["reason"];
	refId?: string | null;
	refType?: string | null;
	shortfall?: number;
}

/** GET …/tickets/entries: the ledger, newest first. */
export async function listTicketEntries(
	userId: string,
	{ cursor, limit }: CursorQuery
): Promise<{ items: RewardTicketEntry[]; nextCursor: string | null }> {
	const docs = await RewardTicketEntryModel.find({
		userId: oid(userId),
		...cursorFilter(cursor, "createdAt"),
	})
		.sort({ createdAt: -1, _id: -1 })
		.limit(limit + 1)
		.lean<EntryRow[]>();
	const page = cursorPage(docs, limit, (d) => ({ id: d._id, v: d.createdAt }));
	return {
		items: page.items.map((d) => ({
			balanceAfter: d.balanceAfter,
			createdAt: d.createdAt.toISOString(),
			delta: d.delta,
			id: String(d._id),
			note: d.note ?? "",
			reason: d.reason,
			refId: d.refId ?? null,
			refType: d.refType ?? null,
			shortfall: d.shortfall ?? 0,
			text: REWARD_TICKET_REASON_TEXT[d.reason] ?? d.reason,
		})),
		nextCursor: page.nextCursor,
	};
}

/**
 * POST /api/commerce/tickets/redeem: spend `cost` tickets for `days` of
 * Titan+, atomically. The price must match the current settings (409
 * PRICE_CHANGED otherwise), the balance must cover it (409
 * INSUFFICIENT_TICKETS).
 */
export async function redeemTicketsForPlus(
	userId: string,
	input: RewardTicketRedeemInput
): Promise<RewardTicketRedeemResult> {
	return await withTransaction(async (session) => {
		const settings = await getTicketSettings(session);
		if (
			settings.redeemCost !== input.cost ||
			settings.redeemDays !== input.days
		) {
			throw new DomainError(
				409,
				"PRICE_CHANGED",
				"The Titan+ price changed. Check the new price and try again.",
				{ cost: settings.redeemCost, days: settings.redeemDays }
			);
		}
		const profile = await ProfileModel.findOne(
			{ userId: oid(userId) },
			{ plusUntil: 1 },
			{ session }
		).lean<{ plusUntil?: Date | null }>();
		if (isLifetime(profile?.plusUntil)) {
			throw new DomainError(
				409,
				"PLUS_LIFETIME",
				"You already have lifetime Titan+, so there is nothing to redeem."
			);
		}
		const { balance } = await debitTickets(
			oid(userId),
			settings.redeemCost,
			{
				meta: { days: settings.redeemDays },
				reason: "redeem.plus",
				refType: "plus",
			},
			session
		);
		const until = await extendPlus(
			userId,
			settings.redeemDays * DAY_MS,
			session
		);
		const span =
			settings.redeemDays === 1 ? "1 day" : `${settings.redeemDays} days`;
		await notifyPlusGift(
			userId,
			until,
			`You redeemed ${settings.redeemCost} tickets for ${span} of Titan+.`,
			session
		);
		return {
			balance,
			cost: settings.redeemCost,
			days: settings.redeemDays,
			plusUntil: until.toISOString(),
		};
	});
}

/**
 * POST /api/admin/tickets/users/:id/adjust (admin+): grant (+) or remove (-)
 * tickets with a reason. Removals stop at 0 and record the shortfall.
 */
export async function adjustTickets(
	actor: StaffActor,
	userId: string,
	{ delta, reason }: { delta: number; reason: string }
): Promise<{ balance: number; delta: number; shortfall: number }> {
	const target = oid(userId);
	const exists = await ProfileModel.exists({ userId: target });
	if (!exists) {
		throw new DomainError(404, "NOT_FOUND", "This player does not exist.");
	}
	const note = reason.trim();
	return await withTransaction(async (session) => {
		const line = { actorId: actor.id, note, refType: "staff" };
		const change =
			delta > 0
				? await creditTickets(
						target,
						delta,
						{ ...line, reason: "staff.grant" },
						session
					)
				: await clawbackTickets(
						target,
						-delta,
						{ ...line, reason: "staff.remove" },
						session
					);
		const verb = delta > 0 ? `granted ${delta}` : `removed ${-change.delta}`;
		await logStaffAction(
			actor,
			`${verb} reward tickets to user ${userId} (balance ${change.balance}): ${note}`,
			{ session }
		);
		return change;
	});
}
