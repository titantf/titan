// Credits for being active in the community Discord server (#170). The
// presence service counts who wrote in which five minutes and sends only that
// (apps/discord-bot/src/activity.ts); the rules are here. Off until
// DISCORD_ACTIVITY_CREDITS is set.
//
// Against farming: one payment per five minutes however much is written, a
// daily cap, only Discord accounts older than a month that are linked to an
// unbanned player of some level, and one Discord account and one website
// account a day belong together. The bot itself only counts a channel in which
// at least two people wrote.
import {
	AccountModel,
	DiscordActivityDayModel,
	type mongoose,
	ProfileModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";

import { Failures } from "../../lib/failures";
import { bannedAmong } from "../core/bans";
import { calculateLevel } from "../stats/formulas";
import type { ActivityRates } from "./community-settings";

/** The bot counts in slots of this length since 1970. */
export const ACTIVITY_SLOT_MS = 5 * 60_000;
/** A slot reported later than this is not paid any more. */
const MAX_SLOTS_LATE = 12;
export const MIN_ACTIVITY_LEVEL = 5;
const MIN_DISCORD_AGE_MS = 30 * 24 * 60 * 60_000;
const DISCORD_EPOCH_MS = 1_420_070_400_000;
const SNOWFLAKE_TIME_SHIFT = BigInt(22);

/** When a Discord account was made; its id holds the time. */
export const discordAccountCreated = (discordId: string): number =>
	// biome-ignore lint/suspicious/noBitwiseOperators: the id's documented layout
	Number(BigInt(discordId) >> SNOWFLAKE_TIME_SHIFT) + DISCORD_EPOCH_MS;

interface Member {
	discordId: string;
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

/** Which of `discordIds` may earn: see the rules at the top. */
async function earners(discordIds: string[], now: Date): Promise<Member[]> {
	const old = discordIds.filter(
		(id) => now.getTime() - discordAccountCreated(id) >= MIN_DISCORD_AGE_MS
	);
	const links = await AccountModel.find({
		accountId: { $in: old },
		providerId: "discord",
	})
		.select({ accountId: 1, userId: 1 })
		.lean<{ accountId: string; userId: mongoose.Types.ObjectId }[]>();
	const profiles = await ProfileModel.find({
		userId: { $in: links.map((l) => l.userId) },
	})
		.select({ score: 1, steamId: 1, userId: 1 })
		.lean<
			{ score?: number; steamId: string; userId: mongoose.Types.ObjectId }[]
		>();
	const byUser = new Map(profiles.map((p) => [String(p.userId), p]));
	const members = links.flatMap((l): Member[] => {
		const p = byUser.get(String(l.userId));
		return p && calculateLevel(p.score ?? 0) >= MIN_ACTIVITY_LEVEL
			? [{ discordId: l.accountId, steamId: p.steamId, userId: l.userId }]
			: [];
	});
	const banned = await bannedAmong(members, now);
	return members.filter((_, i) => !banned[i]);
}

/**
 * Opens the member's book of the day. False: one of the two accounts already
 * has a book with another one today.
 */
async function openDay(
	day: string,
	{ discordId, userId }: Member
): Promise<boolean> {
	try {
		await DiscordActivityDayModel.updateOne(
			{ day, discordId, userId },
			{ $setOnInsert: { cents: 0, slots: [] } },
			{ upsert: true }
		);
		return true;
	} catch (err) {
		if (!isDuplicateKeyError(err)) {
			throw err;
		}
		// Two reports at once may both try to open it; then it is there now.
		const own = await DiscordActivityDayModel.exists({
			day,
			discordId,
			userId,
		});
		return own !== null;
	}
}

/** Pays one member for one slot, once and within the daily cap. */
async function pay(
	{ perDay, perSlot }: ActivityRates,
	slot: number,
	member: Member
): Promise<boolean> {
	const day = new Date(slot * ACTIVITY_SLOT_MS).toISOString().slice(0, 10);
	if (!(await openDay(day, member))) {
		return false;
	}
	const { discordId, userId } = member;
	return withTransaction(async (session) => {
		const { modifiedCount } = await DiscordActivityDayModel.updateOne(
			{
				cents: { $lte: perDay - perSlot },
				day,
				discordId,
				slots: { $ne: slot },
				userId,
			},
			{ $inc: { cents: perSlot }, $push: { slots: slot } },
			{ session }
		);
		if (modifiedCount === 0) {
			return false;
		}
		await credit(userId, "credits", perSlot, {
			reason: "discord.activity",
			session,
		});
		return true;
	});
}

/**
 * Pays the members who were active in `slot`. A slot sent twice is paid once.
 * A member whose payment fails does not keep back the others; the call still
 * fails, so the bot sends the slot again and only who is owed is paid (#6523).
 * Returns how many got credits.
 */
export async function payActivity(
	rates: ActivityRates,
	slot: number,
	discordIds: string[],
	now = new Date()
): Promise<number> {
	const late = Math.floor(now.getTime() / ACTIVITY_SLOT_MS) - slot;
	if (late < 0 || late > MAX_SLOTS_LATE) {
		return 0;
	}
	let paid = 0;
	const failures = new Failures();
	for (const member of await earners([...new Set(discordIds)], now)) {
		// One wallet transaction at a time: this is background work.
		// biome-ignore lint/performance/noAwaitInLoops: see above
		const done = await failures.run(
			{
				action: "discord.activity_failed",
				slot,
				userId: String(member.userId),
			},
			() => pay(rates, slot, member)
		);
		paid += done ? 1 : 0;
	}
	failures.throwIfAny("members did not get their credits for activity");
	return paid;
}
