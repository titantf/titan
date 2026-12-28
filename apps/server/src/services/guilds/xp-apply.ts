// The guild XP job (#245): adds the pending rows of `guild_xp` to their guild,
// raises its level and writes a log line per level, then pays the level
// rewards. Every step is one transaction that can run again: a row is added
// once (it stops being pending in the same write), a level pays a player once
// (the unique row of `guild_level_rewards`).
//
// Rewards are battle pass XP, so they wait while no pass is running. Paid to
// the members who are in the guild then, past their first 24 hours and with
// GUILD_LEVEL_REWARD_MIN_XP added to this guild themselves; accounts that are
// banned or deleted get nothing.
import {
	countsForGuild,
	GUILD_LEVEL_REWARD_MIN_XP,
	guildLevel,
	passRewards,
} from "@hype/contracts/guilds-rules";
import {
	GuildLevelRewardModel,
	GuildMemberModel,
	GuildModel,
	GuildXpModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { Failures } from "../../lib/failures";
import { logEvent } from "../../lib/request-log";
import { siteCtxIn } from "../game/core/site-ctx";
import { activeCampaign } from "../game/quests-law/battlepass";
import { skipsOf } from "../progression/seasons/rewards";
import { clearCache } from "../stats/cache";
import { logGuildEvent } from "./events";
import { notifyAll, type ObjectId, opts, type Session } from "./guards";
import { GUILD_LIST_CACHE } from "./stats";

/** Ledger rows added to one guild per transaction. */
const ROWS = 500;

interface PayGuild {
	_id: ObjectId;
	level: number;
	name: string;
	paidLevel?: number | null;
	tag: string;
}

interface PayMember {
	joinedAt?: Date | null;
	steamId?: string;
	userId: ObjectId;
	xp?: number | null;
}

/** Adds up to ROWS pending rows of one guild; returns the levels it reached. */
async function applyOne(
	guildId: ObjectId,
	now: Date,
	session: Session
): Promise<number> {
	const rows = await GuildXpModel.find(
		{ guildId, pending: true },
		{ amount: 1 },
		opts(session)
	)
		.limit(ROWS)
		.lean<{ _id: ObjectId; amount: number }[]>();
	const ids = rows.map((r) => r._id);
	const guild = await GuildModel.findOneAndUpdate(
		{ _id: guildId },
		{ $inc: { xp: rows.reduce((sum, r) => sum + r.amount, 0) } },
		{ projection: { level: 1, xp: 1 }, returnDocument: "after", session }
	).lean<{ level?: number | null; xp: number }>();
	if (!guild) {
		// Disbanded since: nobody is left to count it for.
		await GuildXpModel.deleteMany({ _id: { $in: ids } }, opts(session));
		return 0;
	}
	await GuildXpModel.updateMany(
		{ _id: { $in: ids } },
		{ $set: { appliedAt: now }, $unset: { pending: 1 } },
		opts(session)
	);
	const from = guild.level ?? 1;
	const { level } = guildLevel(guild.xp);
	if (level <= from) {
		return 0;
	}
	await GuildModel.updateOne(
		{ _id: guildId },
		{ $set: { level } },
		{ session }
	);
	for (let reached = from + 1; reached <= level; reached += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, the log keeps the order of the levels
		await logGuildEvent(guildId, "level", { level: reached }, session);
	}
	return level - from;
}

/**
 * Job step 1: every guild with pending guild XP. A guild that fails does not
 * stop the others; the call throws after them, and the next run tries it.
 */
export async function applyGuildXp(
	now = new Date(),
	signal?: AbortSignal
): Promise<{ guilds: number; levels: number }> {
	const waiting = await GuildXpModel.distinct("guildId", { pending: true });
	const failures = new Failures();
	let guilds = 0;
	let levels = 0;
	for (const guildId of waiting) {
		if (signal?.aborted) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one guild at a time keeps the job's load flat
		const reached = await failures.run(
			{ action: "guilds.xp_failed", guildId: String(guildId) },
			() => withTransaction((session) => applyOne(guildId, now, session))
		);
		if (reached !== undefined) {
			levels += reached;
			guilds += 1;
		}
	}
	if (guilds > 0) {
		clearCache(GUILD_LIST_CACHE);
	}
	failures.throwIfAny("guilds did not get their guild XP");
	return { guilds, levels };
}

/** Pays one member the levels they were not paid yet; returns the pass XP. */
async function payMember(
	guild: PayGuild,
	userId: ObjectId,
	now: Date,
	session: Session
): Promise<number> {
	const levels = passRewards(guild.paidLevel ?? 1, guild.level);
	const ctx = await siteCtxIn(
		{
			ledgerRef: { id: guild._id, type: "Guild" },
			now,
			type: "site.guild.levelReward",
			userId,
		},
		session
	);
	if (
		!(
			ctx &&
			(await GuildMemberModel.exists({ guildId: guild._id, userId }).session(
				session
			))
		)
	) {
		return 0;
	}
	const paid = await GuildLevelRewardModel.find(
		{ level: { $in: levels.map((l) => l.level) }, userId },
		{ level: 1 },
		opts(session)
	).lean<{ level: number }[]>();
	const had = new Set(paid.map((p) => p.level));
	const due = levels.filter((l) => !had.has(l.level));
	if (due.length === 0) {
		return 0;
	}
	await GuildLevelRewardModel.insertMany(
		due.map((l) => ({ ...l, guildId: guild._id, paidAt: now, userId })),
		{ session }
	);
	const amount = due.reduce((sum, l) => sum + l.passXp, 0);
	const { extra } = await ctx.rewards.grant(
		userId,
		[{ amount, kind: "battlepassXp" }],
		{ reason: "guild.levelReward" }
	);
	const added = extra.some(
		({ result }) => (result as { applied?: boolean } | null)?.applied === true
	);
	const got = added
		? `You got ${amount} battle pass XP.`
		: "Your battle pass is full, so there is no XP to add.";
	await notifyAll(
		[
			{
				message: `[${guild.tag}] ${guild.name} is now guild level ${guild.level}. ${got}`,
				recipientId: userId,
				tag: guild.tag,
				title: "Guild level up",
				type: "guild.level",
			},
		],
		session
	);
	return amount;
}

/** The members of `guild` who earned its level rewards. */
async function earnersOf(guild: PayGuild, now: Date): Promise<ObjectId[]> {
	const members = (
		await GuildMemberModel.find(
			{ guildId: guild._id, xp: { $gte: GUILD_LEVEL_REWARD_MIN_XP } },
			{ joinedAt: 1, steamId: 1, userId: 1 }
		).lean<PayMember[]>()
	).filter((m) => countsForGuild(m.joinedAt?.getTime() ?? 0, now.getTime()));
	const skips = await skipsOf(
		members.map((m) => ({
			rank: 0,
			steamId: m.steamId ?? "",
			userId: m.userId,
		})),
		now
	);
	return members.flatMap((m) => {
		const skip = skips.get(String(m.userId));
		// Left out of the seasons only: guild rewards still pay.
		return skip && skip !== "excluded" ? [] : [m.userId];
	});
}

/** Whether a level not paid yet gives battle pass XP (the rest are looks). */
const paysPass = (guild: PayGuild): boolean =>
	passRewards(guild.paidLevel ?? 1, guild.level).length > 0;

/** Pays every earner of `guild`; `failed` when one has to be tried again. */
async function payEarners(
	guild: PayGuild,
	now: Date
): Promise<{ failed: boolean; paid: number }> {
	let failed = false;
	let paid = 0;
	const earners = paysPass(guild) ? await earnersOf(guild, now) : [];
	for (const userId of earners) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one payout after another
			const amount = await withTransaction((session) =>
				payMember(guild, userId, now, session)
			);
			paid += amount > 0 ? 1 : 0;
		} catch (error) {
			failed = true;
			logEvent(
				"warn",
				{
					action: "guilds.level_reward_failed",
					guildId: String(guild._id),
					userId: String(userId),
				},
				error
			);
		}
	}
	return { failed, paid };
}

/** Job step 2: guilds with a level whose members were not paid yet. */
export async function payGuildLevels(
	now = new Date(),
	signal?: AbortSignal
): Promise<{ members: number }> {
	const guilds = await GuildModel.find(
		{
			$expr: { $gt: ["$level", { $ifNull: ["$paidLevel", 1] }] },
			level: { $gt: 1 },
		},
		{ level: 1, name: 1, paidLevel: 1, tag: 1 }
	).lean<PayGuild[]>();
	let members = 0;
	// No pass is running: the levels stay unpaid and are paid once one starts.
	if (guilds.length === 0) {
		return { members };
	}
	const passRuns = (await activeCampaign(now)) !== null;
	for (const guild of guilds) {
		if (signal?.aborted) {
			break;
		}
		if (!passRuns && paysPass(guild)) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one guild after another
		const { failed, paid } = await payEarners(guild, now);
		members += paid;
		if (!failed) {
			await GuildModel.updateOne(
				{ _id: guild._id },
				{ $max: { paidLevel: guild.level } }
			);
		}
	}
	return { members };
}
