// The HQ page from the real guild (GET /api/guilds/:tag). Real today: the
// guild (name, tag, colour, emblem, join mode, members, seats, creation
// date, description), its owner, every member with rank and join date, and
// the viewer's rank. Everything in `HqLaterParts` is absent until the guild
// weekly system sends it; the HQ then carries it through unchanged.
import type { GuildDetail } from "@hype/contracts/guilds";

import type { GuildHq, HqMember, HqWeekly, MemberWeek } from "../types";

/**
 * What the HQ shows once the guild weekly system sends it: the activity
 * log, the contracts and the officers' pick, the rival, the season, the
 * board standing, the trophies, the week's clock, guild XP and each
 * member's week. Every part is absent until then.
 */
export interface HqLaterParts extends Partial<HqWeekly> {
	/** Guild XP from challenges, rivals and races; the level comes from it. */
	guildXp?: number;
	/** Each member's week (points, days played, streak), by user id. */
	memberWeeks?: ReadonlyMap<string, MemberWeek>;
}

const iso = (ms: number): string => new Date(ms).toISOString();

export function hqFromDetail(
	detail: GuildDetail,
	later: HqLaterParts,
	nowMs: number
): GuildHq {
	const { guild, viewer } = detail;
	const { guildXp, memberWeeks, ...weekly } = later;
	const members: HqMember[] = detail.members.map((m) => {
		const week = memberWeeks?.get(m.userId);
		return {
			joinedAt: m.joinedAt,
			player: {
				avatar: m.avatar,
				name: m.name,
				steamId: m.steamId,
				userId: m.userId,
			},
			rank: m.rank,
			...(week ? { week } : {}),
		};
	});
	return {
		...weekly,
		guild: {
			color: guild.color,
			createdAt: guild.createdAt,
			description: guild.description,
			emblem: guild.emblem,
			id: guild.id,
			joinMode: guild.joinMode,
			memberCount: guild.memberCount,
			name: guild.name,
			owner: guild.owner,
			seats: guild.memberCap,
			tag: guild.tag,
			...(guildXp === undefined ? {} : { xp: guildXp }),
		},
		members,
		now: iso(nowMs),
		viewer:
			viewer.rank && viewer.userId
				? { rank: viewer.rank, userId: viewer.userId }
				: null,
	};
}
