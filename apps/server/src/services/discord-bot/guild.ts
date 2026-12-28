// What /guild shows: a guild's public summary, its top members by XP and last
// week's guild contracts score. The same data as the public guild page.
import { emblemTileSvg } from "@hype/contracts/guild-emblem-art";
import { guildTagSchema } from "@hype/contracts/guilds";
import { GUILD_RANK_LABELS } from "@hype/contracts/guilds-limits";
import { WEEK_MS, weekStart } from "@hype/contracts/guilds-week";

import { GuildError } from "../guilds/errors";
import { getGuildDetail } from "../guilds/read";
import { readGuildWeekScore } from "../guilds/week-scores";
import type { GuildView } from "./world-schemas";

const TOP = 5;

async function detailOf(tag: string) {
	try {
		return await getGuildDetail(tag, null);
	} catch (error) {
		if (error instanceof GuildError && error.status === 404) {
			return null;
		}
		throw error;
	}
}

/** A guild by its tag, in any case. */
export async function guildView(rawTag: string): Promise<GuildView> {
	const tag = guildTagSchema.safeParse(rawTag);
	const detail = tag.success ? await detailOf(tag.data) : null;
	if (!detail) {
		return { status: "not_found" };
	}
	const { guild, members } = detail;
	const week = await readGuildWeekScore(
		guild.id,
		weekStart(Date.now()) - WEEK_MS
	);
	return {
		guild: {
			createdAt: guild.createdAt,
			description: guild.description,
			emblemSvg: emblemTileSvg(guild.emblem, guild.color),
			joinMode: guild.joinMode,
			memberCap: guild.memberCap,
			memberCount: guild.memberCount,
			name: guild.name,
			owner: guild.owner?.name ?? null,
			playtimeHours: guild.playtimeHours,
			position: guild.position,
			score: guild.score,
			tag: guild.tag,
		},
		lastWeek: week && { of: week.of, place: week.place, score: week.score },
		rankLabels: { ...GUILD_RANK_LABELS },
		status: "ok",
		top: [...members]
			.sort((a, b) => b.xp - a.xp)
			.slice(0, TOP)
			.map((m) => ({
				level: m.level,
				name: m.name,
				rank: m.rank,
				rebirths: m.rebirths,
				xp: m.xp,
			})),
	};
}
