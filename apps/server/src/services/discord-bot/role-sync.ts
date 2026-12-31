// Discord roles for linked players (level, Titan+, donor, season rank, Maniac
// titles). The API works out which roles a member should have; the presence
// service, the only holder of the bot token, compares that with Discord and
// changes what differs (apps/discord-bot/src/role-sync.ts). Off until
// DISCORD_ROLE_RULES is set.
//
// Titan+ needs no opt-in: every linked player with active Titan+ gets the
// Titan+ role, and loses it when Titan+ ends or the link goes. It says only
// "this Discord member subscribes", never which player they are.
//
// The other roles say "this member is that player" (a level, a donation, a
// season rank, a Maniac title), so only a member who turned sharing on
// (/sharing) gets them, never a private profile. A banned player gets none.
// Sharing off, an unlink or a ban takes the roles back.
import {
	AccountModel,
	DiscordRoleStateModel,
	DonationModel,
	type mongoose,
	ProfileModel,
	TradeBotDonationModel,
} from "@hype/db";

import { isPlusActive } from "../core/badges";
import { bannedAmong } from "../core/bans";
import { seasonLeaderboard } from "../progression/seasons/leaderboard";
import { latestSeason } from "../progression/seasons/seasons";
import { calculateLevel } from "../stats/formulas";
import { heldManiacTitles } from "../titles/maniac-held";
import { type RoleRules, wantedRoles } from "./community-settings";
import { NUDGED } from "./role-nudge";

export { checkRolesOfJoined, checkRolesSoon } from "./role-nudge";

/** Members one call hands out; the bot asks once a minute. */
export const ROLE_BATCH = 25;
const HOUR_MS = 60 * 60_000;
/** When a member is looked at again, by how the last look went. */
const AGAIN_MS = {
	/** Not in the server. The bot says so when they join, if it sees joins. */
	absent: 6 * HOUR_MS,
	/** Discord refused the change (the bot's role is too low, say). */
	failed: HOUR_MS,
	ok: 6 * HOUR_MS,
} as const;
/** After Titan+ ends, so the end is past when the member is looked at. */
const AFTER_END_MS = 5000;

export type RoleOutcome = keyof typeof AGAIN_MS;

export interface RoleWork {
	discordId: string;
	/** Every managed role the member should have; the bot drops the others. */
	roles: string[];
}

interface LinkRow {
	accountId: string;
	shareRank?: boolean;
	userId: mongoose.Types.ObjectId;
}

interface ProfileRow {
	plusUntil?: Date | null;
	score?: number;
	settings?: { privateProfile?: boolean };
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

const DISCORD = { providerId: "discord" } as const;
const SHARED_LINK = { ...DISCORD, shareRank: true } as const;

/** Links matching `match` whose member has no row yet. */
const withoutRow = (match: object, limit: number) =>
	AccountModel.aggregate<{ accountId: string }>([
		{ $match: match },
		{
			$lookup: {
				as: "state",
				foreignField: "discordId",
				from: DiscordRoleStateModel.collection.name,
				localField: "accountId",
			},
		},
		{ $match: { state: { $size: 0 } } },
		{ $limit: limit },
		{ $project: { accountId: 1 } },
	]);

/** Website users with Titan+ now. */
const plusUsers = (now: Date) =>
	ProfileModel.distinct("userId", { plusUntil: { $gt: now } });

/**
 * Linked members with no row yet who may be due a role: those who share, and
 * (with a Titan+ rule) every linked subscriber.
 */
async function newMembers(
	rules: RoleRules,
	limit: number,
	now: Date
): Promise<string[]> {
	const shared = await withoutRow(SHARED_LINK, limit);
	const ids = shared.map((s) => s.accountId);
	if (ids.length < limit && rules.plus.length > 0) {
		const match = {
			...DISCORD,
			accountId: { $nin: ids },
			userId: { $in: await plusUsers(now) },
		};
		const subscribers = await withoutRow(match, limit - ids.length);
		ids.push(...subscribers.map((s) => s.accountId));
	}
	return ids;
}

async function seasonRanks(): Promise<Map<string, number>> {
	const season = await latestSeason();
	const board = season ? await seasonLeaderboard(season.number, null) : null;
	return new Map(
		(board?.items ?? []).map((row) => [row.player.steamId, row.rank])
	);
}

/**
 * The Steam ids among `profiles` that gave the trade bot items of value. Like
 * for the donor levels, a gift Steam took back does not count.
 */
const itemDonors = (profiles: ProfileRow[]) =>
	TradeBotDonationModel.distinct("steamId", {
		state: "received",
		steamId: { $in: profiles.map((p) => p.steamId) },
		valueCents: { $gt: 0 },
	});

/** The roles each of `links` should have, by Discord id. */
async function rolesOf(
	rules: RoleRules,
	links: LinkRow[],
	now: Date
): Promise<Map<string, string[]>> {
	const userIds = links.map((l) => l.userId);
	const sharing = new Set(
		links.filter((l) => l.shareRank === true).map((l) => String(l.userId))
	);
	const profiles = await ProfileModel.find({ userId: { $in: userIds } })
		.select({
			plusUntil: 1,
			score: 1,
			"settings.privateProfile": 1,
			steamId: 1,
			userId: 1,
		})
		.lean<ProfileRow[]>();
	const [banned, donors, gave, ranks, maniacs] = await Promise.all([
		bannedAmong(profiles, now),
		DonationModel.distinct("userId", {
			amountCents: { $gt: 0 },
			userId: { $in: userIds },
		}),
		itemDonors(profiles),
		rules.season.length > 0 ? seasonRanks() : new Map<string, number>(),
		// A title is kept some days after its player last qualified
		// (titles/maniac-ranking.ts), and the role goes with the title.
		heldManiacTitles(rules.maniac.length > 0 ? userIds : []),
	]);
	const donated = new Set(donors.map(String));
	const gaveItems = new Set(gave);
	const byUser = new Map(
		profiles
			.filter((_, i) => !banned[i])
			.map((p) => {
				const user = String(p.userId);
				const plus = isPlusActive(p.plusUntil, now);
				// Without sharing, or with a private profile, Titan+ only.
				const open = sharing.has(user) && p.settings?.privateProfile !== true;
				const facts = open
					? {
							donor: donated.has(user) || gaveItems.has(p.steamId),
							level: calculateLevel(p.score ?? 0),
							maniac: (maniacs.get(user) ?? []).map((title) => title.id),
							plus,
							seasonRank: ranks.get(p.steamId) ?? null,
						}
					: { donor: false, level: 0, maniac: [], plus, seasonRank: null };
				return [user, wantedRoles(rules, facts)];
			})
	);
	return new Map(
		links.map((l) => [l.accountId, byUser.get(String(l.userId)) ?? []])
	);
}

/**
 * The members to look at now, longest due first, then newly linked ones. A
 * member stays due until the bot reports it, so a lost answer is asked again.
 */
export async function dueMembers(
	rules: RoleRules,
	now = new Date()
): Promise<RoleWork[]> {
	const due = await DiscordRoleStateModel.find({ nextAt: { $lte: now } })
		.sort({ nextAt: 1 })
		.limit(ROLE_BATCH)
		.select({ discordId: 1 })
		.lean();
	const ids = due.map((d) => d.discordId);
	if (ids.length < ROLE_BATCH) {
		const fresh = await newMembers(rules, ROLE_BATCH - ids.length, now);
		// The row is there before any role is given, so there is always
		// something to take it back by.
		await Promise.all(
			fresh.map((discordId) =>
				DiscordRoleStateModel.updateOne(
					{ discordId },
					{ $setOnInsert: { nextAt: now } },
					{ upsert: true }
				)
			)
		);
		ids.push(...fresh);
	}
	// This look answers every nudge up to now (role-nudge.ts sets nextAt to 0).
	// One that comes later sets it to 0 again, and the report leaves it due.
	await DiscordRoleStateModel.updateMany(
		{ discordId: { $in: ids }, nextAt: NUDGED },
		{ $set: { nextAt: now } }
	);
	const links = await AccountModel.find({ ...DISCORD, accountId: { $in: ids } })
		.select({ accountId: 1, shareRank: 1, userId: 1 })
		.lean<LinkRow[]>();
	const roles = await rolesOf(rules, links, now);
	return ids.map((discordId) => ({
		discordId,
		roles: roles.get(discordId) ?? [],
	}));
}

/**
 * Whether the rules may still give this member a role (they share, or they
 * have Titan+ and there is a Titan+ rule), and when their Titan+ ends.
 */
async function standing(
	rules: RoleRules,
	discordId: string,
	now: Date
): Promise<{ kept: boolean; plusEnds: Date | null }> {
	const link = await AccountModel.findOne({ ...DISCORD, accountId: discordId })
		.select({ shareRank: 1, userId: 1 })
		.lean<Omit<LinkRow, "accountId">>();
	if (!link) {
		return { kept: false, plusEnds: null };
	}
	const profile =
		rules.plus.length > 0
			? await ProfileModel.findOne({ userId: link.userId })
					.select({ plusUntil: 1 })
					.lean<Pick<ProfileRow, "plusUntil">>()
			: null;
	const plus = isPlusActive(profile?.plusUntil, now);
	return {
		kept: link.shareRank === true || plus,
		plusEnds: plus ? (profile?.plusUntil ?? null) : null,
	};
}

/**
 * Keeps the report and puts the next look at `nextAt`, unless something changed
 * for the member since the bot got their roles: then they stay due.
 */
async function rest(
	discordId: string,
	report: { checkedAt: Date; held: number; outcome: RoleOutcome },
	nextAt: Date
): Promise<void> {
	const { matchedCount } = await DiscordRoleStateModel.updateOne(
		{ discordId, nextAt: { $ne: NUDGED } },
		{ $set: { ...report, nextAt } }
	);
	if (matchedCount === 0) {
		await DiscordRoleStateModel.updateOne({ discordId }, { $set: report });
	}
}

/**
 * The bot's report on one member. `held`: how many managed roles the member
 * has now. A member the rules no longer cover is forgotten once nothing is
 * left, and looked at again at once while something is. A subscriber is
 * looked at again right after Titan+ ends, so the role goes on time.
 * `username`: their Discord name now. The link has the one from the day it was
 * made, and the profile shows it (social/profile-links.ts).
 */
export async function recordRoleCheck(
	rules: RoleRules,
	{
		discordId,
		held,
		outcome,
		username,
	}: {
		discordId: string;
		held: number;
		outcome: RoleOutcome;
		username?: string;
	},
	now = new Date()
): Promise<void> {
	if (username) {
		await AccountModel.updateOne(
			{ ...DISCORD, accountId: discordId, username: { $ne: username } },
			{ $set: { username } }
		);
	}
	const { kept, plusEnds } = await standing(rules, discordId, now);
	// Kept for the Titan+ page's Discord row (plus-role.ts).
	const report = { checkedAt: now, held, outcome };
	if (kept || outcome === "failed") {
		const again = now.getTime() + AGAIN_MS[outcome];
		const end = plusEnds ? plusEnds.getTime() + AFTER_END_MS : again;
		await rest(discordId, report, new Date(Math.min(again, end)));
		return;
	}
	if (outcome === "absent" || held === 0) {
		await DiscordRoleStateModel.deleteOne({
			discordId,
			nextAt: { $ne: NUDGED },
		});
		return;
	}
	await rest(discordId, report, now);
}
