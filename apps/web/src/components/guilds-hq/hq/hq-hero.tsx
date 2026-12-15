import { guildLevel } from "@hype/contracts/guilds-rules";
import { LevelNum } from "@/components/core/num";
import { GuildEst } from "@/components/guilds/guild-est";
import { DetailHero } from "@/components/site/detail-hero";
import { PlayerLink } from "@/components/social/profile-hover";
import { GuildBanner } from "../banner/guild-banner";
import { TagPlate } from "../parts";
import type { GuildHq } from "../types";
import { HeroStats } from "./hero-stats";
import { weekMembers } from "./member-week";

/**
 * The top of the guild's page: the shared detail hero in the guild's colour,
 * its banner beside the name, and the four numbers of the week once the
 * guild weekly system sends them.
 */
export function HqHero({ hq, nowMs }: { hq: GuildHq; nowMs: number }) {
	const { guild, season, standing, week } = hq;
	const level = guild.xp === undefined ? null : guildLevel(guild.xp).level;
	const members = weekMembers(hq.members);
	return (
		<DetailHero
			accent={guild.color}
			chips={
				<span className="font-semibold text-muted-foreground text-xs uppercase tracking-wider">
					{season ? `Guild HQ · ${season.name}` : "Guild HQ"}
				</span>
			}
			media={
				<GuildBanner
					className="drop-shadow-md md:w-48"
					flag={guild}
					label
					size="lg"
				/>
			}
			meta={
				<p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
					<TagPlate className="text-foreground" tag={guild.tag} />
					{level === null ? null : (
						<span className="font-semibold">
							Level <LevelNum value={level} />
						</span>
					)}
					<span className="text-muted-foreground">
						{guild.memberCount} of {guild.seats} members
					</span>
					<GuildEst
						className="text-muted-foreground"
						createdAt={guild.createdAt}
					/>
					{guild.owner ? (
						<span className="text-muted-foreground">
							Owner{" "}
							<PlayerLink
								className="font-medium text-foreground hover:underline"
								steamId={guild.owner.steamId}
							>
								{guild.owner.name}
							</PlayerLink>
						</span>
					) : null}
				</p>
			}
			title={guild.name}
		>
			{guild.description ? (
				<p className="max-w-prose whitespace-pre-line text-muted-foreground text-sm">
					{guild.description}
				</p>
			) : null}
			{week && standing !== undefined && members ? (
				<HeroStats
					memberCount={guild.memberCount}
					members={members}
					nowMs={nowMs}
					standing={standing}
					viewerId={hq.viewer?.userId}
					week={week}
				/>
			) : null}
		</DetailHero>
	);
}
