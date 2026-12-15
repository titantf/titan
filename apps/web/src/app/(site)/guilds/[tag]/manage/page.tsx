import type { GuildDetail } from "@hype/contracts/guilds";
import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { cache } from "react";
import { Num } from "@/components/core/num";
import { GuildEmblem } from "@/components/guilds/emblem";
import { GuildActions } from "@/components/guilds/guild-actions";
import { GuildMembers } from "@/components/guilds/guild-members";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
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
 * requests (officers, owner), settings, leave and disband, staff tools. The
 * guild HQ itself is /guilds/[tag].
 */
export default async function GuildManagePage({ params }: Props) {
	const detail = await load((await params).tag);
	const { guild } = detail;
	return (
		<PageContainer className="space-y-8">
			<div>
				<BackLink
					className="mb-3"
					href={`/guilds/${encodeURIComponent(guild.tag)}` as Route}
				>
					Guild HQ
				</BackLink>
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
										{" · Owner "}
										<PlayerLink
											className="hover:underline"
											steamId={guild.owner.steamId}
										>
											{guild.owner.name}
										</PlayerLink>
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
					label="Leaderboard"
					value={guild.position ? `#${guild.position}` : "-"}
				/>
				<Stat
					label="Members"
					value={`${guild.memberCount}/${guild.memberCap}`}
				/>
				<Stat label="Total XP" value={<Num value={guild.score} />} />
				<Stat
					label="Hours played"
					value={<Num value={guild.playtimeHours} />}
				/>
			</dl>
			<GuildMembers detail={detail} />
		</PageContainer>
	);
}
