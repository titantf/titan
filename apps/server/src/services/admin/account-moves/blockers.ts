// What refuses a move to another Steam account (#246): bans and staff roles,
// which a move must not get around, and everything still open, because the
// other player, the trade bot or a game server finds it by the old SteamID64.
import type { AccountMoveBlockerRow } from "@hype/contracts/account-moves";
import {
	AccountMoveModel,
	BanModel,
	ExchangeOrderModel,
	GamePresenceModel,
	IpBanModel,
	KeyPaymentOrderModel,
	KeyTradeOfferModel,
	type mongoose,
	RoleGrantModel,
	ShadowBanModel,
	Tf2TradePostModel,
	TradeBanModel,
	TradeBotDonationModel,
} from "@hype/db";
import { activeBanFilter, userMirrorBanned } from "@hype/db/lib/bans";

import { getBlockers } from "../../core/account-data/blockers";
import { pendingDeletionOf } from "../../core/account-data/requests";
import { activeShadowBanFilter } from "../../core/shadow-bans";
import type { Parties, Party } from "./parties";

type Session = mongoose.ClientSession;
type Code = AccountMoveBlockerRow["code"];
type Row = AccountMoveBlockerRow;

/** Stop a deletion, not a move: they stay with the player's user id. */
const FINE_TO_MOVE = new Set<Code>([
	"event-rewards",
	"faction-owner",
	"guild-owner",
	"lottery",
	"player-contracts",
	"titan-plus",
]);

const stillOn = (now: Date) => ({
	$or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
});

const found = (codes: [Code, number][], side: Row["side"]): Row[] =>
	codes
		.filter(([, count]) => count > 0)
		.map(([code, count]) => ({ code, count, side }));

/**
 * Bans of either account and accounts an earlier move locked. Checked in the
 * preview and again inside the transaction, so a ban given in between wins.
 */
export async function banBlockers(
	party: Party,
	side: Row["side"],
	now: Date,
	session: Session | null = null
): Promise<Row[]> {
	const { steamId, user } = party;
	const bans = await BanModel.countDocuments(
		activeBanFilter(steamId, now, "any")
	).session(session);
	const tradeBans = await TradeBanModel.countDocuments({
		$and: [stillOn(now), { $or: [{ userId: user._id }, { steamId }] }],
		liftedAt: null,
	}).session(session);
	const shadowBans = await ShadowBanModel.countDocuments({
		...activeShadowBanFilter(now),
		$or: [{ userId: user._id }, { steamId }],
	}).session(session);
	const ipBans = await IpBanModel.countDocuments({
		...stillOn(now),
		revokedAt: null,
		steamId,
	}).session(session);
	const moves = await AccountMoveModel.countDocuments({
		$or: [{ userId: user._id }, { shellUserId: user._id }],
		status: { $ne: "done" },
	}).session(session);
	const mirror = !user.movedAt && userMirrorBanned(user, now);
	return found(
		[
			["already-moved", moves + (user.movedAt ? 1 : 0)],
			["banned", bans || (mirror ? 1 : 0)],
			["trade-banned", tradeBans],
			["shadow-banned", shadowBans],
			["ip-banned", ipBans],
		],
		side
	);
}

export interface OpenSubject {
	role?: string | null;
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

/**
 * Open things of one account that would break half-way through. Checked before
 * the move, again as its last step (./switch.ts) and once it is made
 * (./sweep.ts), because none of these rows is locked by the move.
 */
export async function openBlockers(
	{ role, steamId, userId }: OpenSubject,
	side: Row["side"]
): Promise<Row[]> {
	const [
		shared,
		deletion,
		grants,
		playing,
		keyOrders,
		exchanges,
		keyOffers,
		donations,
		posts,
	] = await Promise.all([
		getBlockers({ role, userId: String(userId) }),
		pendingDeletionOf(String(userId)),
		RoleGrantModel.countDocuments({ steamId }),
		GamePresenceModel.countDocuments({ endedAt: null, steamId }),
		KeyPaymentOrderModel.countDocuments({
			$or: [{ userId }, { steamId }],
			open: true,
		}),
		ExchangeOrderModel.countDocuments({
			status: { $in: ["awaiting_payment", "awaiting_trade", "pending"] },
			userId,
		}),
		KeyTradeOfferModel.countDocuments({
			$or: [{ userId }, { partnerSteamId: steamId }],
			state: { $in: ["claimed", "held"] },
		}),
		TradeBotDonationModel.countDocuments({ state: "accepting", steamId }),
		Tf2TradePostModel.countDocuments({
			ownerId: userId,
			status: { $in: ["open", "bumped"] },
		}),
	]);
	const staff = shared.some((row) => row.code === "staff-role");
	return [
		...shared
			.filter((row) => !FINE_TO_MOVE.has(row.code))
			.map((row) => ({ ...row, side })),
		...found(
			[
				["staff-role", staff ? 0 : grants],
				["pending-deletion", deletion ? 1 : 0],
				["in-game", playing],
				["key-orders", keyOrders],
				["exchange-orders", exchanges],
				["key-offers", keyOffers],
				["bot-donation", donations],
				["trade-posts", posts],
			],
			side
		),
	];
}

const openSubject = ({ steamId, user }: Party): OpenSubject => ({
	role: user.role,
	steamId,
	userId: user._id,
});

/** The open things of both accounts as they are now, outside a transaction. */
export async function openOnBoth({ from, to }: Parties): Promise<Row[]> {
	const rows = await Promise.all([
		openBlockers(openSubject(from), "from"),
		openBlockers(openSubject(to), "to"),
	]);
	return rows.flat();
}

/** Everything that refuses the move, on both accounts. */
export async function moveBlockers(
	parties: Parties,
	now: Date
): Promise<Row[]> {
	const rows = await Promise.all([
		banBlockers(parties.from, "from", now),
		banBlockers(parties.to, "to", now),
		openOnBoth(parties),
	]);
	return rows.flat();
}
