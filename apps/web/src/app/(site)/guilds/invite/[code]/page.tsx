import type { GuildLinkPreview } from "@hype/contracts/guild-social";
import { buttonVariants } from "@hype/ui/components/button";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { cache, type ReactNode } from "react";

import { LinkEnded } from "@/components/core/link-ended";
import { Num } from "@/components/core/num";
import { LinkJoinButton } from "@/components/guilds/link-join-button";
import { GuildBanner } from "@/components/guilds-hq/banner/guild-banner";
import { PageContainer } from "@/components/site/page-header";
import { RelativeTime } from "@/components/site/relative-time";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { apiGetOrNull } from "@/lib/api";
import { NOINDEX, pageMetadata } from "@/lib/seo";
import { guildInviteSeo } from "@/lib/seo-guild";

interface Props {
	params: Promise<{ code: string }>;
}

/** Request-cached so generateMetadata and the page share one API call. */
const load = cache((code: string) =>
	apiGetOrNull<GuildLinkPreview>(
		`/api/guilds/invite-links/${encodeURIComponent(code)}`
	)
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { code } = await params;
	const link = await load(code);
	if (!link) {
		return { ...NOINDEX, title: "Invite link ended" };
	}
	return {
		...pageMetadata({
			...guildInviteSeo(link),
			image: null,
			path: `/guilds/invite/${code}`,
		}),
		...NOINDEX,
	};
}

const guildHref = (tag: string) =>
	`/guilds/${encodeURIComponent(tag)}` as Route;

/** The button and its line, by who opened the link. */
function answerFor(
	{ guild, viewer }: GuildLinkPreview,
	code: string
): { action: ReactNode; note: string | null } {
	const open = (tag: string, label: string) => (
		<Link
			className={buttonVariants({ size: "lg", variant: "secondary" })}
			href={guildHref(tag)}
		>
			{label}
		</Link>
	);
	if (viewer.guildTag === guild.tag) {
		return {
			action: open(guild.tag, "Open your guild"),
			note: "You are already in this guild.",
		};
	}
	if (viewer.guildTag) {
		return {
			action: open(viewer.guildTag, `Open [${viewer.guildTag}]`),
			note: `You are in [${viewer.guildTag}]. You can be in one guild at a time, so leave it first to join this one.`,
		};
	}
	if (guild.memberCount >= guild.memberCap) {
		return {
			action: open(guild.tag, "See the guild"),
			note: "The guild is full right now. The link works again when a seat is free.",
		};
	}
	if (!viewer.signedIn) {
		return {
			action: <SteamSignInButton size="lg" />,
			note: "Sign in and you come back here to join.",
		};
	}
	return { action: <LinkJoinButton code={code} tag={guild.tag} />, note: null };
}

/** /guilds/invite/[code]: what an invite link opens, and the Join button. */
export default async function GuildInvitePage({ params }: Props) {
	const { code } = await params;
	const link = await load(code);
	if (!link) {
		return (
			<LinkEnded
				href="/guilds"
				label="See all guilds"
				title="This invite has ended"
			>
				The link ran out, was used up or was cancelled. Ask the guild for a new
				one.
			</LinkEnded>
		);
	}
	const { guild, usesLeft } = link;
	const { action, note } = answerFor(link, code);
	return (
		<PageContainer className="max-w-xl">
			<article className="flex flex-col items-center rounded-3xl bg-card px-6 pb-8 text-center">
				<GuildBanner className="w-24 drop-shadow-md" flag={guild} label />
				<p className="mt-5 text-muted-foreground text-sm">
					You are invited to join
				</p>
				<h1 className="mt-1.5 text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
					<span className="text-muted-foreground">[{guild.tag}]</span>{" "}
					{guild.name}
				</h1>
				{guild.description ? (
					<p className="mt-3 max-w-prose whitespace-pre-line text-sm">
						{guild.description}
					</p>
				) : null}
				<dl className="mt-5 flex gap-8 text-sm">
					<div>
						<dt className="text-muted-foreground text-xs">Members</dt>
						<dd className="font-semibold tabular-nums">
							{guild.memberCount} of {guild.memberCap}
						</dd>
					</div>
					<div>
						<dt className="text-muted-foreground text-xs">Total XP</dt>
						<dd className="font-semibold tabular-nums">
							<Num value={guild.score} />
						</dd>
					</div>
				</dl>
				<div className="mt-6">{action}</div>
				{note ? (
					<p className="mt-3 max-w-sm text-muted-foreground text-sm">{note}</p>
				) : null}
				<p className="mt-5 text-muted-foreground text-xs">
					{"Link ends "}
					<RelativeTime date={link.expiresAt} withTitle />
					{usesLeft === null
						? null
						: ` · ${usesLeft} ${usesLeft === 1 ? "use" : "uses"} left`}
				</p>
			</article>
		</PageContainer>
	);
}
