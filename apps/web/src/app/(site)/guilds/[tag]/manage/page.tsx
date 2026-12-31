import type { GuildDetail } from "@hype/contracts/guilds";
import { GUILD_RANK_LABELS } from "@hype/contracts/guilds-limits";
import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { cache } from "react";
import { Num } from "@/components/core/num";
import { GuildEmblem } from "@/components/guilds/emblem";
import { GuildActions } from "@/components/guilds/guild-actions";
import { GuildMembers } from "@/components/guilds/guild-members";
import { GuildsNav } from "@/components/guilds-hq/guilds-nav";
import { PlayerRole } from "@/components/player/player-level";
import { ReadFlairName } from "@/components/player/read-flair-name";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { RootAccessBar } from "@/components/site/root-access-bar";
import { PlayerLink } from "@/components/social/profile-hover";
import { apiGetForPage } from "@/lib/api";

/** Same shape the API accepts (2 to 5 letters or digits, any case). */
const TAG_RE = /^[A-Za-z0-9]{2,5}$/;

interface Props {
	params: Promise<{ tag: string }>;
}

const JOIN_TEXT: Record<GuildDetail["guild"]["joinMode"], string> = {
	invite: "Invite only",
	open: "Open to everyone",
	request: "Join by request",
};

/** Request-cached so generateMetadata and the page share one API call. */
const load = cache(async (tag: string) => {
	if (!TAG_RE.test(tag)) {
		notFound();
	}
	return await apiGetForPage<GuildDetail>(
		`/api/guilds/${encodeURIComponent(tag.toUpperCase())}`
	);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { guild } = await load((await params).tag);
	return {
		description: guild.description || `[${guild.tag}] ${guild.name}`,
		robots: { follow: false, index: false },
		title: `Manage [${guild.tag}] ${guild.name}`,
	};
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
	return (
		<div className="rounded-2xl bg-card p-4">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="font-semibold text-lg tabular-nums">{value}</dd>
		</div>
	);
}

/**
 * /guilds/[tag]/manage: the guild's members with rank tools, open invites and
 * requests (officers, owner), settings, leave and disband, staff tools. Root
 * has the owner's tools in every guild (#5077). The guild HQ itself is
 * /guilds/[tag].
 */
export default async function GuildManagePage({ params }: Props) {
	const detail = await load((await params).tag);
	const { guild, viewer } = detail;
	const href = (tag: string) => `/guilds/${encodeURIComponent(tag)}`;
	const own = viewer.guildTag ? href(viewer.guildTag) : null;
	return (
		<PageContainer className="space-y-8">
			<div>
				<GuildsNav
					current={viewer.rank === null ? null : "hq"}
					links={{
						board: "/guilds",
						hq: own,
						manage: `${href(guild.tag)}/manage`,
						results: own ? `${own}/results` : null,
					}}
				/>
				<BackLink className="mb-3" href={href(guild.tag) as Route}>
					Guild HQ
				</BackLink>
				{viewer.staff.manage && guild.owner ? (
					<RootAccessBar owner={guild.owner} />
				) : null}
				<header className="flex flex-wrap items-end justify-between gap-4">
					<div className="flex min-w-0 items-start gap-4">
						<GuildEmblem
							className="size-14 rounded-xl"
							color={guild.color}
							emblem={guild.emblem}
						/>
						<div className="min-w-0 space-y-1.5">
							<h1 className="text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
								<span className="text-muted-foreground">[{guild.tag}]</span>{" "}
								{guild.name}
							</h1>
							<p className="text-[15px] text-muted-foreground">
								{JOIN_TEXT[guild.joinMode]}
								{guild.owner ? (
									<>
										{` · ${GUILD_RANK_LABELS.owner} `}
										<PlayerLink
											className="hover:underline"
											steamId={guild.owner.steamId}
										>
											<ReadFlairName steamId={guild.owner.steamId}>
												{guild.owner.name}
											</ReadFlairName>
										</PlayerLink>
										<PlayerRole
											className="ms-1 align-[-0.125em]"
											marks="contributor"
											steamId={guild.owner.steamId}
										/>
									</>
								) : null}
							</p>
							{guild.description ? (
								<p className="max-w-prose whitespace-pre-line text-sm">
									{guild.description}
								</p>
							) : null}
						</div>
					</div>
					<GuildActions detail={detail} />
				</header>
			</div>
			<dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
				<Stat
					label="Season rank"
					value={guild.position ? `#${guild.position}` : "-"}
				/>
				<Stat
					label="Members"
					value={`${guild.memberCount}/${guild.memberCap}`}
				/>
				<Stat label="Season score" value={<Num value={guild.seasonScore} />} />
				<Stat
					label="Hours played"
					value={<Num value={guild.playtimeHours} />}
				/>
			</dl>
			<GuildMembers detail={detail} />
		</PageContainer>
	);
}
