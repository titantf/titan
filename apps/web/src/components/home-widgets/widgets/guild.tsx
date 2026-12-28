"use client";

import type { GuildSummary, MyGuilds } from "@hype/contracts/guilds";
import { GUILD_RANK_LABELS } from "@hype/contracts/guilds-limits";
import { UsersIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { Num } from "@/components/core/num";
import { OpenSection } from "@/components/core/open-section";
import { CreateGuildDialog } from "@/components/guilds/create-guild-dialog";
import { GuildBanner } from "@/components/guilds-hq/banner/guild-banner";
import { guildVars, TagPlate } from "@/components/guilds-hq/parts";
import { useMe } from "@/hooks/use-me";
import { useMyGuild } from "@/hooks/use-my-guild";
import { useT } from "@/i18n/provider";
import { HOME_WIDGET_TITLES } from "@/lib/home-widgets";

import {
	WidgetCard,
	WidgetEmpty,
	WidgetLink,
	WidgetLoading,
} from "../widget-card";
import { firstLoad, WidgetFailed } from "../widget-failed";
import {
	Activity,
	ContractLine,
	guildHref,
	usePlayingNow,
} from "./guild-parts";

type Rank = NonNullable<MyGuilds["membership"]>["rank"];

const RANK_LABELS: Readonly<Record<Rank, string>> = GUILD_RANK_LABELS;

const LINK = "font-semibold text-brand-text hover:underline";

/**
 * Banner, name and tag; your rank, members and who is playing now; the
 * season place and season XP (#1207's season fields of the guild).
 */
function GuildHead({ guild, rank }: { guild: GuildSummary; rank: Rank }) {
	const t = useT();
	const playing = usePlayingNow(guild.tag);
	return (
		<Link
			className="-mx-2 mb-1 flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-background/70"
			href={guildHref(guild.tag)}
			style={guildVars(guild.color)}
		>
			<GuildBanner className="h-10 w-7" flag={guild} size="sm" />
			<span className="min-w-0 flex-1">
				<span className="flex min-w-0 items-center gap-2">
					<span className="truncate font-semibold text-sm">{guild.name}</span>
					<TagPlate flag={guild} tag={guild.tag} />
				</span>
				<span className="block truncate text-muted-foreground text-xs">
					{t(RANK_LABELS[rank])} ·{" "}
					{t("{count} of {max} members", {
						count: guild.memberCount,
						max: guild.memberCap,
					})}
					{playing
						? ` · ${t("{count} playing now", { count: playing })}`
						: null}
				</span>
				<span className="block truncate text-muted-foreground text-xs">
					{guild.position && guild.season
						? `${t("#{rank} in Season {season}", { rank: guild.position, season: guild.season })} · `
						: null}
					<Num suffix=" season XP" value={guild.seasonXp} />
				</span>
			</span>
		</Link>
	);
}

/** Not in a guild: find one, or found one. */
function NoGuild({ invites }: { invites: number }) {
	const t = useT();
	return (
		<>
			<WidgetEmpty icon={UsersIcon}>
				{invites > 0 ? (
					<>
						You have{" "}
						<Link className={LINK} href="/guilds">
							{invites === 1 ? "a guild invite" : `${invites} guild invites`}
						</Link>
						.
					</>
				) : (
					t("You are not in a guild yet.")
				)}
			</WidgetEmpty>
			<div className="mt-3 flex flex-wrap items-center gap-3">
				<Link className={LINK} href={"/guilds/discover" as Route}>
					{t("Find a guild")}
				</Link>
				<CreateGuildDialog />
			</div>
		</>
	);
}

/**
 * Guild (#912): your guild (GET /api/guilds/me through useMyGuild) with your
 * rank, its size, who is playing now, its season place, this week's guild
 * contract and the newest lines of its log, kept fresh by the "guild-log"
 * live topic. Hidden while the API holds guilds off (OpenSection), like
 * every other link to /guilds.
 */
export function GuildWidget() {
	const t = useT();
	const me = useMe();
	const mine = useMyGuild();
	const membership = mine.data?.membership ?? null;

	let body: ReactNode;
	if (me.isPending || (me.data && firstLoad(mine))) {
		body = <WidgetLoading rows={3} />;
	} else if (!me.data) {
		body = (
			<WidgetEmpty>
				<Link className={LINK} href="/login">
					Sign in
				</Link>{" "}
				to see your guild.
			</WidgetEmpty>
		);
	} else if (!mine.data) {
		body = (
			<WidgetFailed queries={[mine]}>
				{t("Could not load your guild.")}
			</WidgetFailed>
		);
	} else if (membership) {
		const { guild } = membership;
		body = (
			<>
				<GuildHead guild={guild} rank={membership.rank} />
				<ContractLine guild={guild} />
				<Activity guild={guild} />
				<div className="mt-3">
					<WidgetLink href={`${guildHref(guild.tag)}/activity`}>
						{t("View all")}
					</WidgetLink>
				</div>
			</>
		);
	} else {
		body = <NoGuild invites={mine.data.invites.length} />;
	}

	return (
		<OpenSection href="/guilds">
			<WidgetCard
				action={
					membership ? (
						<WidgetLink href={guildHref(membership.guild.tag)}>
							{t("Open")}
						</WidgetLink>
					) : null
				}
				title={t(HOME_WIDGET_TITLES.guild)}
			>
				{body}
			</WidgetCard>
		</OpenSection>
	);
}
