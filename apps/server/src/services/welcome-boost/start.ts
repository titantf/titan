// The starting credits of a new player (#1716): paid once per Steam account,
// after the first minutes of active play on our servers.
//
// Never twice: `startPaidAt` of the account's one welcome boost row is set in
// the transaction that pays, and only while it is empty. A game event that is
// sent again, two servers at once or a second launch run find it set.
import { type mongoose, ProfileModel, WelcomeBoostModel } from "@hype/db";
import { credit } from "@hype/db/lib/wallet";
import {
	ECONOMY_WELCOME_BOOST_NOTICE,
	type WelcomeBoostNotice,
} from "@hype/game-contract";

import { notify } from "../core/notifications";
import { type EarlyRead, earlyAnswer } from "../game/core/early-reads";
import type { EventCtx } from "../game/core/registry";
import type { PlaytimeSeconds } from "../game/players-chat/playtime";
import { DAY_MS, dollarsText, minutesText, untilText } from "./give";
import { welcomeBoostRules } from "./rules";

export const WELCOME_START_REASON = "welcome.start";

/** The fields of a `welcome_boosts` row the payout reads. */
export interface StartRow {
	_id: mongoose.Types.ObjectId;
	activeSeconds: number;
	endsAt: Date;
	pct: number;
	startCents: number;
	startsAt: Date;
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

/** Rows that still wait for their starting credits. */
export const START_WAITING = {
	kind: "new",
	startCents: { $gt: 0 },
	startPaidAt: null,
} as const;

/** Seconds on a team without the AFK ones. */
export const activeSecondsOf = (played: {
	afk?: number;
	blu?: number;
	red?: number;
}): number =>
	Math.max(0, (played.red ?? 0) + (played.blu ?? 0) - (played.afk ?? 0));

/**
 * Pays `row` in `session` and tells the player on the site. Null when it was
 * paid already; else the new balance and the line for the game's chat.
 */
export async function payWelcomeStart(
	row: StartRow,
	opts: { minutes: number; now: Date; session: mongoose.ClientSession }
): Promise<{ balance: number; line: string } | null> {
	const { minutes, now, session } = opts;
	const claimed = await WelcomeBoostModel.updateOne(
		{ ...START_WAITING, _id: row._id },
		{ $set: { startPaidAt: now } },
		{ session }
	);
	if (claimed.modifiedCount === 0) {
		return null;
	}
	const balance = await credit(row.userId, "credits", row.startCents, {
		reason: WELCOME_START_REASON,
		ref: { id: row._id, type: "WelcomeBoost" },
		session,
	});
	const profile = await ProfileModel.findOne(
		{ userId: row.userId },
		{ "settings.timezone": 1 },
		{ session }
	).lean<{ settings?: { timezone?: string | null } | null }>();
	const amount = dollarsText(row.startCents);
	const hold =
		row.endsAt > now
			? ` You can send or trade credits from ${untilText(row.endsAt, profile?.settings?.timezone)}.`
			: "";
	await notify(
		{
			category: "activity",
			href: "/shop",
			message: `You played ${minutesText(minutes)} on our servers and got ${amount} in credits. Spend them in the shop.${hold}`,
			payload: {
				amountCents: row.startCents,
				holdUntil: hold ? row.endsAt.toISOString() : null,
			},
			recipientId: row.userId,
			title: `${amount} to start`,
			type: "boost.start",
		},
		session
	);
	return {
		balance,
		line: `You got ${amount} in credits for your first ${minutesText(minutes)} of play! Type !shop to spend them.${hold}`,
	};
}

/** Do starting credits still wait for this player? Read before the transaction (#1459). */
export const earlyStart: EarlyRead<boolean> = {
	load: async ({ steamId }) =>
		(await WelcomeBoostModel.exists({ ...START_WAITING, steamId })) !== null,
};

/** Counts the active play of one counter flush, and pays at the threshold. */
export async function countWelcomePlay(
	ctx: EventCtx,
	{ afk, team }: PlaytimeSeconds
): Promise<void> {
	const { session, steamId, userId } = ctx;
	const active = activeSecondsOf({ ...team, afk });
	if (!(steamId && userId && active > 0 && ctx.server.trust === "official")) {
		return;
	}
	// Nearly everyone got them long ago.
	if (earlyAnswer(ctx, earlyStart) === false) {
		return;
	}
	// By both: the row of a deleted account stays, and pays nobody who comes
	// back on the same Steam account.
	const row = await WelcomeBoostModel.findOneAndUpdate(
		{ ...START_WAITING, steamId, userId },
		{ $inc: { activeSeconds: active } },
		{ returnDocument: "after", session }
	).lean<StartRow>();
	if (!row) {
		return;
	}
	const rules = await welcomeBoostRules(session);
	if (!rules.creditsOn || row.activeSeconds < rules.startMinutes * 60) {
		return;
	}
	const paid = await payWelcomeStart(row, {
		minutes: rules.startMinutes,
		now: ctx.receivedAt,
		session,
	});
	if (!paid) {
		return;
	}
	ctx.hot(steamId, "wallet.credits", paid.balance);
	const notice: WelcomeBoostNotice = {
		days: Math.max(
			1,
			Math.round((row.endsAt.getTime() - row.startsAt.getTime()) / DAY_MS)
		),
		kind: "new",
		pct: row.pct,
		text: paid.line,
		until: Math.floor(row.endsAt.getTime() / 1000),
	};
	ctx.notice(steamId, ECONOMY_WELCOME_BOOST_NOTICE, notice);
}
