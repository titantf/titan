import { GUILD_RANK_LABELS } from "@hype/contracts/guilds-limits";
import { guildLevel } from "@hype/contracts/guilds-rules";
import { cn } from "@hype/ui/lib/utils";
import { LevelNum } from "@/components/core/num";
import { GuildEst } from "@/components/guilds/guild-est";
import { PlayerLevel } from "@/components/player/player-level";
import { DetailHero } from "@/components/site/detail-hero";
import { PlayerLink } from "@/components/social/profile-hover";
import { GuildBanner } from "../banner/guild-banner";
import { TagPlate } from "../parts";
import type { GuildHq } from "../types";
import { HeroStats } from "./hero-stats";
import { weekMembers } from "./member-week";
import { TotalStats } from "./total-stats";

/**
 * The top of the guild's page: the shared detail hero in the guild's colour,
 * its banner hanging beside the name, and four numbers: those of the week
 * once the guild weekly system sends them, the all time ones until then.
 */
export function HqHero({ hq, nowMs }: { hq: GuildHq; nowMs: number }) {
	const { guild, season, standing, week } = hq;
	const level = guild.xp === undefined ? null : guildLevel(guild.xp).level;
	const members = weekMembers(hq.members);
	return (
		<DetailHero
			accent={guild.color}
			chips={
				<span className="w-full font-semibold text-muted-foreground text-xs uppercase tracking-wider">
					{season ? `Guild HQ · ${season.name}` : "Guild HQ"}
				</span>
			}
			// The banner hangs a little over the hero's lower edge.
			className="overflow-visible max-md:text-center"
			media={
				<GuildBanner
					className={cn(
						"mx-auto drop-shadow-md max-md:-mt-7 md:-mt-9 md:-mb-12 md:w-48",
						// A description makes the hero taller: the banner keeps up.
						guild.description ? "lg:w-60" : "lg:w-56"
					)}
					flag={guild}
					label
					size="lg"
				/>
			}
			meta={
				<p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm max-md:justify-center">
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
							{GUILD_RANK_LABELS.owner}{" "}
							<PlayerLink
								className="font-medium text-foreground hover:underline"
								steamId={guild.owner.steamId}
							>
								{guild.owner.name}
							</PlayerLink>{" "}
							<PlayerLevel
								className="align-middle"
								marks={false}
								steamId={guild.owner.steamId}
							/>
						</span>
					) : null}
				</p>
			}
			title={
				<span className="block text-[clamp(2.25rem,6vw,3.75rem)] leading-[0.92]">
					{guild.name}
				</span>
			}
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
			) : (
				<TotalStats
					members={hq.members}
					nowMs={nowMs}
					seats={guild.seats}
					totals={hq.totals}
					viewerId={hq.viewer?.userId}
				/>
			)}
		</DetailHero>
	);
}
