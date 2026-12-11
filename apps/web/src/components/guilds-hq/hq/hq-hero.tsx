import { guildLevel } from "@hype/contracts/guilds-rules";
import type { Route } from "next";
import Link from "next/link";
import { GuildEst } from "@/components/guilds/guild-est";
import { GuildBanner } from "../banner/guild-banner";
import { guildVars, TagPlate } from "../parts";
import type { GuildHq } from "../types";
import { HeroStats } from "./hero-stats";
import { weekMembers } from "./member-week";

/**
 * The top of the guild's page: its banner hanging from the edge of the
 * card, the name, and the four numbers of the week once the guild weekly
 * system sends them.
 */
export function HqHero({ hq, nowMs }: { hq: GuildHq; nowMs: number }) {
	const { guild, season, standing, week } = hq;
	const level = guild.xp === undefined ? null : guildLevel(guild.xp).level;
	const members = weekMembers(hq.members);
	return (
		<header
			className="relative rounded-3xl border md:mb-12"
			style={{
				...guildVars(guild.color),
				background: `color-mix(in oklch, ${guild.color} 13%, var(--card))`,
			}}
		>
			<div className="flex flex-col items-center gap-x-9 gap-y-4 px-5 pb-6 md:flex-row md:items-start md:px-9 md:pb-0">
				<GuildBanner
					className="-mt-px drop-shadow-md md:-mb-10 md:w-48"
					flag={guild}
					label
					size="lg"
				/>
				<div className="min-w-0 flex-1 text-center md:py-7 md:text-left">
					<p className="font-semibold text-muted-foreground text-xs uppercase tracking-wider">
						{season ? `Guild HQ · ${season.name}` : "Guild HQ"}
					</p>
					<h1 className="mt-2 text-balance font-display font-extrabold text-[clamp(2rem,9vw,3.25rem)] uppercase leading-[0.92]">
						{guild.name}
					</h1>
					<p className="mt-2.5 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-sm md:justify-start">
						<TagPlate
							className="border-foreground/30 text-foreground"
							tag={guild.tag}
						/>
						{level === null ? null : (
							<span className="font-semibold">Level {level}</span>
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
								<Link
									className="font-medium text-foreground hover:underline"
									href={`/u/${guild.owner.steamId}` as Route}
									prefetch={false}
								>
									{guild.owner.name}
								</Link>
							</span>
						) : null}
					</p>
					{guild.description ? (
						<p className="mt-3 max-w-prose whitespace-pre-line text-muted-foreground text-sm">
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
				</div>
			</div>
		</header>
	);
}
